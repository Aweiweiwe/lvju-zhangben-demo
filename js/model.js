/**
 * 旅居账本 · 成本模型 + 一日方案求解器
 * 纯函数，无 DOM 依赖，可单独测试
 *
 * 核心链路：钱 → 能住多久 → 住哪个板块 → 省下的钱 → 今天怎么过
 */

/* ---------------- 单板块日成本 ---------------- */

function resolveLodging(block, input) {
  if (input.lodging === 'rent' || input.lodging === 'bed') return input.lodging;
  // auto：连第一个月都压不起，就别谈整租了，按床位算
  const rent = rentMode(block, input, []);
  if (input.budget < rent.upfront + rent.dayCost * 30) return 'bed';
  return 'rent';
}

/**
 * 全局住宿方式：整租是"这笔钱能不能整租"这个问题的答案，对所有板块应当一致，
 * 否则三张卡会拿床位去和整租比，比的是两件事。
 */
function resolveMode(input) {
  if (input.lodging === 'rent' || input.lodging === 'bed') return input.lodging;
  let minFirst = Infinity;
  REGIONS.forEach((r) => {
    r.blocks.forEach((b) => {
      const d = rentMode(b, input, input.levers || []);
      minFirst = Math.min(minFirst, d.upfront + d.dayCost * 30);
    });
  });
  return input.budget < minFirst ? 'bed' : 'rent';
}

function rentMode(block, input, levers) {
  const { people, month, cooking, chronic, commute, room } = input;
  const season = SEASON_FACTOR[month] || 1;
  const priceIndex = block.priceIndex;

  let rentM = Math.round(block.rent[room] * season);
  let foodRate = FOOD_RATE[cooking] || FOOD_RATE.half;
  let foodM = Math.round(foodRate * 30 * people * priceIndex);

  if (levers.indexOf('bargain') >= 0) rentM = Math.round(rentM * 0.92);
  if (levers.indexOf('bulk') >= 0) foodM = Math.round(foodM * 0.92);
  if (levers.indexOf('halfcook') >= 0) foodM = Math.round(foodRate * 30 * people * priceIndex * 0.70);

  const water = 25 * people + (cooking === 'out' ? 0 : 15);
  const electricity = Math.round((70 + 35 * people) * block.elecFactor + (cooking === 'out' ? 0 : 20));
  const gas = cooking === 'out' ? 0 : 70;
  const utilityM = water + electricity + gas;

  const broadbandM = room === 'single' ? 50 : 70;

  // 交通按"到地铁的步行分钟"算，不按区算 —— 这是板块差异最容易被忽略的一笔
  const transportM = 90 + block.metro.min * 4 + (block.metro.min > 15 ? 60 : 0) + (commute ? 120 : 0);

  const medicalM = chronic ? 180 : 60;
  const miscM = 120 + 40 * people;

  const monthly = rentM + utilityM + broadbandM + foodM + transportM + medicalM + miscM;
  const deposit = rentM;
  const agent = Math.round(rentM * (room === 'single' ? 0.3 : 0.5));
  const upstream = deposit + agent + 200 + 200;

  return {
    mode: 'rent',
    rent: rentM, utility: utilityM, broadband: broadbandM, food: foodM,
    transport: transportM, medical: medicalM, misc: miscM,
    monthly, dayCost: monthly / 30, upfront: upstream,
    breakdown: [
      { key: 'rent',      label: '房租',     value: rentM,      src: 'rent' },
      { key: 'utility',   label: '水电燃气', value: utilityM,   src: 'utility' },
      { key: 'broadband', label: '宽带',     value: broadbandM, src: 'utility' },
      { key: 'food',      label: '伙食',     value: foodM,      src: 'price' },
      { key: 'transport', label: '交通',     value: transportM, src: 'poi' },
      { key: 'medical',   label: '医疗备药', value: medicalM,   src: 'medical' },
      { key: 'misc',      label: '杂费',     value: miscM,      src: 'hidden' }
    ]
  };
}

function bedMode(block, input, region) {
  const { people, month, cooking, chronic } = input;
  const season = SEASON_FACTOR[month] || 1;
  const priceIndex = block.priceIndex;
  const bed = Math.round((BED_RATE[region.id] || 45) * (people >= 2 ? people * 0.95 : 1) * (season > 1.1 ? 1.15 : 1));

  let foodRate = FOOD_RATE[cooking] || FOOD_RATE.half;
  let foodD = foodRate * people * priceIndex;
  if (input.levers.indexOf('bulk') >= 0) foodD *= 0.92;
  if (input.levers.indexOf('halfcook') >= 0) foodD = (FOOD_RATE.half * people * priceIndex) * 0.94;

  const transportD = (90 + block.metro.min * 4 + (input.commute ? 120 : 0)) / 30;
  const medicalD = (chronic ? 180 : 60) / 30;
  const miscD = (60 + 20 * people) / 30;

  const dayCost = bed + foodD + transportD + medicalD + miscD;
  const monthly = dayCost * 30;

  return {
    mode: 'bed',
    rent: bed * 30, utility: 0, broadband: 0, food: foodD * 30,
    transport: transportD * 30, medical: medicalD * 30, misc: miscD * 30,
    monthly, dayCost, upfront: 200,
    bedRate: bed,
    breakdown: [
      { key: 'rent',      label: '床位（含水电）', value: bed * 30,     src: 'bed' },
      { key: 'food',      label: '伙食',           value: foodD * 30,   src: 'price' },
      { key: 'transport', label: '交通',           value: transportD * 30, src: 'poi' },
      { key: 'medical',   label: '医疗备药',       value: medicalD * 30, src: 'medical' },
      { key: 'misc',      label: '杂费',           value: miscD * 30,   src: 'hidden' }
    ]
  };
}

function calcBlock(block, region, input, modeOverride) {
  const mode = modeOverride || resolveLodging(block, input);
  const detail = mode === 'bed' ? bedMode(block, input, region) : rentMode(block, input, input.levers || []);
  const canDays = Math.max(0, Math.floor((input.budget - detail.upfront) / detail.dayCost));
  const cost = detail.upfront + detail.dayCost * input.days;
  const balance = input.budget - cost;
  const ratio = canDays / input.days;
  const verdict = ratio >= 1.15 ? 'ok' : ratio >= 1 ? 'edge' : 'fail';

  const pool = balance > 0 ? Math.floor(balance * 0.7) : 0;
  const perDay = pool > 0 ? Math.floor(pool / input.days) : 0;

  return {
    id: block.id, block, region,
    name: block.name, regionName: region.name,
    ...detail,
    canDays, cost, balance, ratio, verdict,
    gapDays: balance < 0 ? Math.ceil(input.days - canDays) : 0,
    pool, perDay,
    levers: getLevers(block, region, input, detail)
  };
}

/* ---------------- 省钱杠杆 ---------------- */
function getLevers(block, region, input, detail) {
  const months = input.days / 30;
  const list = [
    {
      id: 'bargain', label: '和房东谈月租',
      desc: '住满 60 天就是长租，月租能谈 8%。这个价得你自己开口',
      save: Math.round(detail.rent * 0.08 * months),
      available: input.days >= 60 && detail.mode === 'rent',
      why: detail.mode === 'bed' ? '按床位算，没有议价空间' : '住不满 60 天，房东不认长租'
    },
    {
      id: 'bulk', label: '菜场批发，别去超市',
      desc: '一次买三天，伙食降 8%',
      save: Math.round(detail.food * 0.08 * months),
      available: input.cooking !== 'out',
      why: '你选了全外食，没有食材可省'
    }
  ];
  if (input.cooking === 'out') {
    list.push({
      id: 'halfcook', label: '改成一半自己做',
      desc: '外食改半开火，伙食降 30%',
      save: Math.round(detail.food * 0.30 * months),
      available: true, why: ''
    });
  }
  return list;
}

/* ---------------- 全量计算 ---------------- */
function calcAll(input) {
  const mode = resolveMode(input);
  const blocks = [];
  REGIONS.forEach((region) => {
    region.blocks.forEach((block) => blocks.push(calcBlock(block, region, input, mode)));
  });

  const regions = REGIONS.map((region) => {
    const list = blocks.filter((b) => b.region.id === region.id);
    const sorted = list.slice().sort((a, b) => b.canDays - a.canDays);
    return {
      id: region.id, name: region.name, region,
      best: sorted[0],
      worst: sorted[sorted.length - 1],
      blocks: list
    };
  });

  return { blocks, regions };
}

function findBlock(results, id) {
  return results.blocks.find((b) => b.id === id) || results.blocks[0];
}

/* ---------------- 反推：住 N 天要多少钱 ---------------- */
function needFor(blockResult, days) {
  return Math.ceil((blockResult.upfront + blockResult.dayCost * days) / 100) * 100;
}

/* ---------------- 人话结论 ---------------- */
function humanConclusion(results, input) {
  const sel = findBlock(results, input.blockId);
  const p = [];
  if (input.budget < 600) {
    p.push(`¥${input.budget} 在昆明不算旅居，算过路。`);
  }
  if (sel.mode === 'bed') {
    p.push(`这笔钱压不起整租的押金，我们按青旅床位 ¥${sel.bedRate}/天 算：${sel.name} 能住 ${sel.canDays} 天。`);
  } else if (sel.verdict === 'ok') {
    p.push(`这笔钱在${sel.regionName}·${sel.name}能住 ${sel.canDays} 天，你想住 ${input.days} 天，宽裕。`);
  } else if (sel.verdict === 'edge') {
    p.push(`${sel.name}刚好够 ${sel.canDays} 天，住满就没了——中间不能生病、不能临时买机票回家。`);
  } else {
    p.push(`${sel.name}只够 ${sel.canDays} 天，差 ${sel.gapDays} 天，缺 ${money(-sel.balance)}。`);
  }

  const gd = results.regions.find((r) => r.id === 'guandu');
  if (gd && gd.best) {
    const gap = gd.worst.canDays - gd.best.canDays;
    if (gap >= 5) p.push(`同一个官渡区，最便宜的${gd.best.name}和${gd.worst.name}差 ${gap} 天——区这一级装不下这个差异。`);
  }

  const season = SEASON_FACTOR[input.month];
  if (season >= 1.12) p.push(`${input.month} 月是避寒旺季，房租涨了一成半。`);
  else if (season <= 0.85) p.push(`${input.month} 月是淡季，房租全年最低。`);
  return p.join('');
}

/* ---------------- 不确定项 ---------------- */
function uncertainties() {
  const list = [
    { item: '取暖 / 空调电费', delta: 180, why: '昆明没有集中供暖，用空调还是电暖器差一倍，帖子里基本不写' },
    { item: '中介费', delta: 700, why: '半个月到一个月房租，房东直租可省，但概率不到三成' },
    { item: '退租损失', delta: 400, why: '押金扣款、提前退租违约金，旅居者几乎都会碰上一次' }
  ];
  return { list, worst: list.reduce((s, x) => s + x.delta, 0) };
}

/* ---------------- 一日方案求解器 ---------------- */
/**
 * 输入条件，输出"今天怎么过"。不限量 —— 每天换条件就是新方案。
 * 规则：能生成就生成，生成不了就说清为什么，绝不给空结果。
 */
function solveDay(opts) {
  const region = REGIONS.find((r) => r.id === opts.regionId) || REGIONS[0];
  const blocked = {};
  (opts.excluded || []).forEach((k) => { blocked['e:' + k] = true; });
  (opts.visited || []).forEach((k) => { blocked['v:' + k] = true; });

  const rain = opts.weather === 'rain';
  const wantIndoor = opts.indoor === 'indoor' ? true : opts.indoor === 'outdoor' ? false : null;
  const avail = opts.hours;

  const all = [];
  region.play.forEach((x) => all.push({ ...x, kind: 'play' }));
  region.eat.forEach((x) => all.push({ ...x, kind: 'eat', indoor: true }));
  if (opts.dayTrip) region.trip.forEach((x) => all.push({ ...x, kind: 'trip' }));

  const seasonOk = (x) => !x.season || x.season.indexOf(opts.month) >= 0;
  const budget = opts.budget;

  let cand = all.map((x) => ({ ...x, cost: x.price }));

  cand = cand.filter((x) => {
    if (!seasonOk(x)) return false;
    if (blocked['v:' + x.name] || blocked['e:' + x.name]) return false;
    return true;
  });

  // 硬条件：时长、预算、室内外
  cand = cand.filter((x) => x.hours <= avail + 0.5);
  cand = cand.filter((x) => (budget <= 0 ? x.cost === 0 : x.cost <= budget));
  if (wantIndoor !== null) cand = cand.filter((x) => x.indoor === wantIndoor);

  const warn = [];
  if (opts.people >= 5) warn.push('5 个人，多数小店坐不下，得拼两桌');

  // 要吃饭就先留出饭钱，别让主项把预算一次花光
  const eatPool = cand.filter((x) => x.kind === 'eat' && x.meal);
  const mealMin = opts.meal && eatPool.length
    ? eatPool.reduce((m, x) => Math.min(m, x.cost), Infinity)
    : 0;

  const plays = cand.filter((x) => x.kind === 'play' || x.kind === 'trip')
    .filter((x) => x.cost <= Math.max(budget - mealMin, 0));
  const eats = eatPool.slice().sort((a, b) => a.cost - b.cost);

  const target = Math.max(budget - mealMin, 0) * 0.55;

  function score(x) {
    let s = 10;
    s -= Math.abs(x.cost - target) / Math.max(budget, 20) * 4;
    if (budget >= 20 && x.cost === 0) s -= 1.5;
    if (rain && x.indoor) s += 4;
    if (rain && x.indoor === false) s -= 2;
    if (avail >= 6 && x.kind === 'trip') s += 2;
    if (x.kind === 'play') s += 0.6;
    return s;
  }

  plays.sort((a, b) => score(b) - score(a));

  const steps = [];
  let left = budget;
  let hoursLeft = avail;

  const rotate = (arr) => {
    if (!arr.length) return null;
    return arr[(opts.alt || 0) % arr.length];
  };

  const main = rotate(plays);
  if (main) {
    steps.push({ type: 'play', name: main.name, cost: main.cost, hours: main.hours, note: main.note, indoor: main.indoor });
    left -= main.cost;
    hoursLeft -= main.hours;
  }

  if (opts.meal) {
    const eatable = eats.filter((x) => x.cost <= Math.max(left, 0)).sort((a, b) => a.cost - b.cost);
    const pick = eatable[(opts.alt || 0) % Math.max(eatable.length, 1)] || eats[0];
    if (pick && pick.cost <= Math.max(left, 0)) {
      steps.push({ type: 'eat', name: pick.name, cost: pick.cost, hours: pick.hours, note: pick.note, indoor: true });
      left -= pick.cost;
      hoursLeft -= pick.hours;
    } else if (eats.length) {
      warn.push('剩下的钱不够吃' + eats[0].name + '，先回去开火');
    }
  }

  if (hoursLeft >= 1 && left >= 0) {
    const extra = cand.filter((x) => x.kind !== 'eat')
      .find((x) => x.cost <= left && x.hours <= hoursLeft && !steps.some((s) => s.name === x.name));
    if (extra) {
      steps.push({ type: 'extra', name: extra.name, cost: extra.cost, hours: extra.hours, note: extra.note, indoor: extra.indoor });
      left -= extra.cost;
      hoursLeft -= extra.hours;
    }
  }

  // 雨天备选：主项在室外就补一个室内兜底
  let backup = null;
  if (main && main.indoor === false) {
    backup = region.play.filter((x) => x.indoor === true && seasonOk(x))
      .sort((a, b) => a.cost - b.cost)[0] || null;
  }

  if (!steps.length) {
    return {
      empty: true, steps, backup, warn,
      total: 0, hoursLeft: avail,
      why: explain(opts, cand, region)
    };
  }

  const total = steps.reduce((s, x) => s + x.cost, 0);
  const used = {};
  steps.forEach((s) => { used[s.name] = true; });
  return {
    empty: false, steps, backup, warn,
    total,
    spentHours: steps.reduce((s, x) => s + x.hours, 0),
    hoursLeft: avail - steps.reduce((s, x) => s + x.hours, 0),
    why: explain(opts, cand, region),
    alternatives: cand.filter((x) => (x.kind === 'play' || x.kind === 'trip') && !used[x.name]).slice(0, 3)
  };
}

function explain(opts, cand, region) {
  const bits = [];
  if (opts.weather === 'rain') bits.push('今天下雨，先给室内的');
  if (opts.indoor === 'indoor') bits.push('你只想待在室内');
  if (opts.indoor === 'outdoor') bits.push('你只想在外面走');
  if (opts.hours <= 2) bits.push('只有两小时，不跑远');
  if (opts.dayTrip) bits.push('允许出城，所以有一日线路');
  if (opts.budget <= 0) bits.push('预算 0，只给不花钱的');
  if (!cand.length) bits.push('按这些条件这个区没有对得上的，放宽一条就有');
  return bits.join('；');
}

function money(n) {
  return '¥' + Math.round(n).toLocaleString('zh-CN');
}
