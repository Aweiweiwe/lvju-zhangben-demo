/**
 * 旅居账本 · 交互与渲染
 * 两个标签页：怎么住（一次性决策） / 怎么过（每天一次）
 * 两者用一个数字相连：结余 → 今天可花
 */

const state = {
  ...DEFAULTS,
  tab: 'stay',
  visited: [],
  excluded: [],
  alt: 0,
  weather: 'sun',
  hours: 4,
  indoor: 'any',
  dayTrip: false,
  meal: true,
  budgetMode: 'auto'
};

let R = null;

/* ---------------- 小组件 ---------------- */
function segHTML(opts, value) {
  return opts.map((o) => {
    const on = String(o.v) === String(value) ? ' class="on"' : '';
    return `<button data-v="${o.v}"${on}>${o.t}</button>`;
  }).join('');
}

function bindSeg(el, field, after) {
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const raw = btn.dataset.v;
    const v = raw === 'true' ? true : raw === 'false' ? false : isNaN(raw) || raw === '' ? raw : Number(raw);
    state[field] = v;
    if (field === 'people') state.room = roomForPeople(state.people);
    if (field === 'regionId') state.blockId = null;
    state.alt = 0;
    if (after) after();
    render();
  });
}

/* ---------------- 初始化 ---------------- */
function init() {
  const peopleOpts = [1, 2, 3, 4, 5].map((n) => ({ v: n, t: n + ' 人' }));
  document.getElementById('segPeople').innerHTML = segHTML(peopleOpts, state.people);
  bindSeg(document.getElementById('segPeople'), 'people');

  const dayOpts = [
    { v: 15, t: '半月' }, { v: 30, t: '1 个月' }, { v: 60, t: '2 个月' },
    { v: 90, t: '3 个月' }, { v: 180, t: '半年' }, { v: 365, t: '一年' }
  ];
  document.getElementById('segDays').innerHTML = segHTML(dayOpts, state.days);
  bindSeg(document.getElementById('segDays'), 'days', () => {
    document.getElementById('days').value = state.days;
  });

  const cookOpts = [{ v: 'full', t: '自己开火' }, { v: 'half', t: '一半一半' }, { v: 'out', t: '全外食' }];
  document.getElementById('segCooking').innerHTML = segHTML(cookOpts, state.cooking);
  bindSeg(document.getElementById('segCooking'), 'cooking');

  const roomOpts = Object.keys(ROOM_LABEL).map((k) => ({ v: k, t: ROOM_LABEL[k].split(' / ')[0] }));
  document.getElementById('segRoom').innerHTML = segHTML(roomOpts, state.room);
  bindSeg(document.getElementById('segRoom'), 'room');

  const lodgeOpts = [{ v: 'auto', t: '自动' }, { v: 'rent', t: '整租' }, { v: 'bed', t: '床位' }];
  document.getElementById('segLodging').innerHTML = segHTML(lodgeOpts, state.lodging);
  bindSeg(document.getElementById('segLodging'), 'lodging');

  const chronOpts = [{ v: false, t: '不用' }, { v: true, t: '要备药' }];
  document.getElementById('segChronic').innerHTML = segHTML(chronOpts, state.chronic);
  bindSeg(document.getElementById('segChronic'), 'chronic');

  const commuteOpts = [{ v: false, t: '不用' }, { v: true, t: '要' }];
  document.getElementById('segCommute').innerHTML = segHTML(commuteOpts, state.commute);
  bindSeg(document.getElementById('segCommute'), 'commute');

  const sel = document.getElementById('month');
  sel.innerHTML = Array.from({ length: 12 }, (_, i) =>
    `<option value="${i + 1}"${i + 1 === state.month ? ' selected' : ''}>${i + 1} 月</option>`
  ).join('');
  sel.addEventListener('change', (e) => {
    state.month = Number(e.target.value);
    state.alt = 0;
    render();
  });

  document.getElementById('budget').addEventListener('input', (e) => {
    state.budget = Number(e.target.value);
    state.alt = 0;
    render();
  });

  document.getElementById('days').addEventListener('input', (e) => {
    state.days = Number(e.target.value);
    state.alt = 0;
    render();
  });

  document.getElementById('moreToggle').addEventListener('click', (e) => {
    const box = document.getElementById('condMore');
    box.hidden = !box.hidden;
    e.target.textContent = box.hidden ? '更多 4 项' : '收起';
  });

  document.getElementById('tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab');
    if (!btn) return;
    switchTab(btn.dataset.tab);
  });

  document.querySelectorAll('.fold-btn').forEach((b) => {
    b.addEventListener('click', () => {
      const target = document.getElementById('fold-' + b.dataset.fold);
      target.hidden = !target.hidden;
      b.classList.toggle('on', !target.hidden);
    });
  });

  render();
}

function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === tab));
  document.getElementById('view-stay').hidden = tab !== 'stay';
  document.getElementById('view-day').hidden = tab !== 'day';
  if (tab === 'day') {
    state.budgetMode = 'auto';
    state.alt = 0;
  }
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------------- 主渲染 ---------------- */
function render() {
  R = calcAll(state);

  if (!state.blockId || !R.blocks.some((b) => b.id === state.blockId)) {
    state.blockId = R.regions.find((r) => r.id === state.regionId).best.id;
  }

  document.getElementById('budgetLabel').textContent = money(state.budget);
  document.getElementById('daysLabel').textContent = state.days + ' 天';
  document.getElementById('budget').value = state.budget;
  document.getElementById('days').value = state.days;

  reRenderSegs();

  const sel = findBlock(R, state.blockId);

  document.getElementById('conclusion').textContent = humanConclusion(R, state);

  renderNeed(sel);
  renderCards();
  renderRegionDetail(sel);
  renderPlan(sel);
  renderBreakdown(sel);
  renderBacktest();
  renderDay(sel);
}

function reRenderSegs() {
  const map = {
    segPeople: { opts: [1, 2, 3, 4, 5].map((n) => ({ v: n, t: n + ' 人' })), val: state.people },
    segDays: {
      opts: [{ v: 15, t: '半月' }, { v: 30, t: '1 个月' }, { v: 60, t: '2 个月' },
             { v: 90, t: '3 个月' }, { v: 180, t: '半年' }, { v: 365, t: '一年' }],
      val: state.days
    },
    segCooking: { opts: [{ v: 'full', t: '自己开火' }, { v: 'half', t: '一半一半' }, { v: 'out', t: '全外食' }], val: state.cooking },
    segRoom: { opts: Object.keys(ROOM_LABEL).map((k) => ({ v: k, t: ROOM_LABEL[k].split(' / ')[0] })), val: state.room },
    segLodging: { opts: [{ v: 'auto', t: '自动' }, { v: 'rent', t: '整租' }, { v: 'bed', t: '床位' }], val: state.lodging },
    segChronic: { opts: [{ v: false, t: '不用' }, { v: true, t: '要备药' }], val: state.chronic },
    segCommute: { opts: [{ v: false, t: '不用' }, { v: true, t: '要' }], val: state.commute }
  };
  Object.keys(map).forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = segHTML(map[id].opts, map[id].val);
  });
}

/* ---------------- 「住 N 天要多少钱」 ---------------- */
function renderNeed(sel) {
  const need = needFor(sel, state.days);
  const diff = need - state.budget;
  const el = document.getElementById('needLine');
  if (diff > 0) {
    el.innerHTML = `住满 ${state.days} 天，${sel.name}要 <b>${money(need)}</b>，你差 <b class="bad">${money(diff)}</b>
      <button class="mini" id="topUp">补到够</button>`;
    const btn = document.getElementById('topUp');
    if (btn) {
      btn.addEventListener('click', () => {
        state.budget = Math.min(60000, need);
        state.alt = 0;
        render();
      });
    }
  } else {
    el.innerHTML = `住满 ${state.days} 天要 <b>${money(need)}</b>，还剩 <b class="good">${money(-diff)}</b>`;
  }
}

/* ---------------- 三张区卡 ---------------- */
function renderCards() {
  const covers = { guandu: '#ece3d4', chenggong: '#e2e8de', oldtown: '#e3e4e9' };
  document.getElementById('cards').innerHTML = R.regions.map((r) => {
    const best = r.best;
    const badge = { ok: '可行', edge: '临界', fail: '不可行' }[best.verdict];
    const range = r.worst.canDays === best.canDays ? `区内 ${best.block.name}` : `区内 ${r.worst.canDays}–${best.canDays} 天`;
    const on = r.id === state.regionId ? ' selected' : '';
    return `<div class="card ${best.verdict}${on}" data-region="${r.id}">
      <div class="cover" style="background:${covers[r.id] || '#eee'}">
        <img src="${r.region.cover}" alt="" onerror="this.remove()">
        <span class="cover-name">${r.name}</span>
      </div>
      <div class="card-body">
        <div class="card-head">
          <span class="card-name">${r.name}</span>
          <span class="badge ${best.verdict}">${badge}</span>
        </div>
        <div class="card-num">${best.canDays}<small>天</small></div>
        <div class="card-line">按${best.block.name}算 · ${range}</div>
        <p class="card-tag">${r.region.tagline}</p>
        <div class="card-foot">看板块与房源 →</div>
      </div>
    </div>`;
  }).join('');

  document.querySelectorAll('.card').forEach((el) => {
    el.addEventListener('click', () => {
      state.regionId = el.dataset.region;
      const reg = R.regions.find((r) => r.id === state.regionId);
      state.blockId = reg.best.id;
      state.budgetMode = 'auto';
      state.alt = 0;
      render();
      document.getElementById('regionDetail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

/* ---------------- 板块详情 ---------------- */
function renderRegionDetail(sel) {
  const region = sel.region;

  const chips = region.blocks.map((b) => {
    const r = findBlock(R, b.id);
    const on = b.id === state.blockId ? ' on' : '';
    return `<button class="block-chip${on}" data-block="${b.id}">
      <span>${b.name}</span><b>${r.canDays} 天</b>
    </button>`;
  }).join('');

  const listings = sel.block.listings.map((l) => `
    <div class="listing">
      <div class="lst-main">
        <span class="lst-title">${l.title}</span>
        <span class="lst-meta">${ROOM_LABEL[l.room]} · ${l.pay} · 走 ${l.metroMin} 分钟到地铁</span>
        <span class="lst-note">${l.note}</span>
      </div>
      <span class="lst-rent">${money(l.rent)}<small>/月</small></span>
    </div>`).join('');

  const eats = region.eat.map((x) => {
    const s = x.season ? `<i class="season">${x.season[0]}–${x.season[x.season.length - 1]} 月</i>` : '';
    return `<li><span>${x.name}${s}</span><em>${x.price ? x.price + ' 元' : '免费'}</em></li>`;
  }).join('');

  const plays = region.play.map((x) => {
    const s = x.season ? `<i class="season">${x.season[0]}–${x.season[x.season.length - 1]} 月</i>` : '';
    return `<li><span>${x.name}${s}</span><em>${x.price ? x.price + ' 元' : '免费'} · ${x.hours} 小时</em></li>`;
  }).join('');

  const modeNote = sel.mode === 'bed'
    ? `<div class="mode-note">这个预算压不起整租的押金，我们按青旅床位 ${money(sel.bedRate)}/天 算。想整租，把预算抬到 ${money(sel.upfront + sel.dayCost * 30)} 以上。</div>`
    : '';

  document.getElementById('regionDetail').innerHTML = `
    <div class="rd-head">
      <h2>${region.name} · 你想住在哪一块</h2>
      <p>${region.desc}</p>
    </div>
    <div class="block-chips">${chips}</div>

    <div class="block-card">
      <div class="bc-left">
        <h3>${sel.block.name}<span class="bc-days">${sel.canDays} 天</span></h3>
        <p class="bc-tag">${sel.block.tagline}</p>
        <p class="bc-desc">${sel.block.desc}</p>
        <div class="bc-fit"><span class="good">适合</span>${sel.block.fit.join(' · ')}</div>
        <div class="bc-fit"><span class="bad">不适合</span>${sel.block.unfit.join(' · ')}</div>
        <div class="bc-dist">
          <span><b>${sel.block.metro.min}</b> 分钟地铁</span>
          <span><b>${sel.block.market.min}</b> 分钟菜场</span>
          <span><b>${sel.block.super.min}</b> 分钟超市</span>
          <span><b>${sel.block.hospital.min}</b> 分钟医院</span>
        </div>
      </div>
      <div class="bc-right">
        <p class="bc-sub">这里的房源 · 挂牌样本</p>
        ${listings}
        <p class="bc-src">采集于 2026-12-05 · 58同城/安居客 · 置信度 推算</p>
      </div>
    </div>
    ${modeNote}

    <div class="poi-grid">
      <div class="poi">
        <p class="poi-h">吃</p>
        <ul>${eats}</ul>
      </div>
      <div class="poi">
        <p class="poi-h">买</p>
        <ul>
          <li><span>菜市场 · ${sel.block.market.name}</span><em>走 ${sel.block.market.min} 分钟</em></li>
          <li><span>超市 · ${sel.block.super.name}</span><em>走 ${sel.block.super.min} 分钟</em></li>
        </ul>
      </div>
      <div class="poi">
        <p class="poi-h">行</p>
        <ul>
          <li><span>${sel.block.metro.name}</span><em>走 ${sel.block.metro.min} 分钟</em></li>
          <li><span>公交</span><em>3–6 条线，2 元起</em></li>
          <li><span>${sel.block.hospital.name}</span><em>${sel.block.hospital.min} 分钟</em></li>
        </ul>
      </div>
      <div class="poi">
        <p class="poi-h">玩</p>
        <ul>${plays}</ul>
      </div>
    </div>
  `;

  document.querySelectorAll('.block-chip').forEach((el) => {
    el.addEventListener('click', () => {
      state.blockId = el.dataset.block;
      state.budgetMode = 'auto';
      state.alt = 0;
      render();
    });
  });
}

/* ---------------- 省钱杠杆 + 池子 ---------------- */
function renderPlan(sel) {
  const levers = sel.levers.map((lv) => {
    const on = state.levers.indexOf(lv.id) >= 0;
    if (!lv.available) {
      return `<div class="lever off">
        <span class="lever-label">${lv.label}</span>
        <span class="lever-save">不可用</span>
        <span class="lever-desc">${lv.why}</span>
      </div>`;
    }
    return `<button class="lever${on ? ' on' : ''}" data-lever="${lv.id}">
      <span class="lever-label">${lv.label}</span>
      <span class="lever-save">${on ? '已省' : '省'} ${money(lv.save)}</span>
      <span class="lever-desc">${lv.desc}</span>
    </button>`;
  }).join('');

  const note = sel.pool > 0
    ? `住满 ${state.days} 天还剩 <b>${money(sel.balance)}</b>。我们只拿七成当可玩预算，留下 <b>${money(Math.round(sel.balance * 0.3))}</b> 给你一定会遇到的超支 —— 旅居没人不超支。`
    : `住满要 <b>${money(sel.cost)}</b>，比预算多 <b>${money(-sel.balance)}</b>。先把住解决，盒子还能开免费的。`;

  document.getElementById('planPanel').innerHTML = `
    <div class="plan-head">
      <div>
        <h2>省下来的钱，才是能玩的钱</h2>
        <p class="plan-sub">${sel.name} · ${sel.mode === 'bed' ? '按床位' : '按整租'}</p>
      </div>
      <div class="pool">
        <span>可玩预算</span>
        <strong>${money(sel.pool)}</strong>
        <em>${sel.pool > 0 ? '每天约 ' + money(sel.perDay) : '只剩免费的了'}</em>
      </div>
    </div>
    <div class="levers">${levers}</div>
    <p class="plan-note">${note}</p>
    <button class="cta" id="toDay">拿这笔钱看看今天怎么过 →</button>
  `;

  document.querySelectorAll('.lever[data-lever]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.lever;
      state.levers = state.levers.indexOf(id) >= 0
        ? state.levers.filter((x) => x !== id)
        : state.levers.concat(id);
      state.alt = 0;
      render();
    });
  });

  const cta = document.getElementById('toDay');
  if (cta) cta.addEventListener('click', () => switchTab('day'));
}

/* ---------------- 明细 / 回测 ---------------- */
function renderBreakdown(sel) {
  const rows = sel.breakdown.map((it) => {
    const s = DATA_SOURCES[it.src] || DATA_SOURCES.rent;
    const pct = Math.round(it.value / sel.monthly * 100);
    return `<tr>
      <td>${it.label}<span class="src ${s.confidence}" title="${s.type} · ${s.date} · ${s.note}">${s.confidence}</span></td>
      <td>${money(it.value)}</td>
      <td class="dim">${pct}%</td>
    </tr>`;
  }).join('');

  const u = uncertainties();

  document.getElementById('fold-bd').innerHTML = `
    <table>
      <thead><tr><th>${sel.regionName}·${sel.name} · 月度</th><th>金额</th><th>占比</th></tr></thead>
      <tbody>
        ${rows}
        <tr class="total"><td>月度合计</td><td>${money(sel.monthly)}</td><td></td></tr>
        <tr><td>一次性（押金 + 中介 + 入住 + 水电预存）</td><td>${money(sel.upfront)}</td><td></td></tr>
        <tr><td>住满 ${state.days} 天总计</td><td>${money(sel.cost)}</td><td></td></tr>
      </tbody>
    </table>

    <p class="section-title">三个最大不确定项</p>
    <div class="unc">
      ${u.list.map((x) => `· <b>${x.item}</b> 可能多花 ${money(x.delta)} —— ${x.why}`).join('<br>')}
      <br><br>三项同时往坏处走，要多备 <span class="warn">${money(u.worst)}</span>，所以它们标的是"估算"。
    </div>

    <p class="section-title">数据来源</p>
    <div class="unc">
      ${Object.keys(DATA_SOURCES).map((k) => {
        const v = DATA_SOURCES[k];
        return `· <b>${v.note}</b> —— ${v.type} · ${v.date} · <span class="src ${v.confidence}">${v.confidence}</span>`;
      }).join('<br>')}
    </div>
  `;
}

function renderBacktest() {
  const rows = BACKTEST.map((s) => {
    const region = REGIONS.find((r) => r.id === s.regionId);
    const block = region.blocks.find((b) => b.id === s.blockId) || region.blocks[0];
    const est = rentMode(block, Object.assign({}, DEFAULTS, s, { levers: [] }), []).monthly;
    const err = (est - s.actual) / s.actual;
    return {
      err,
      html: `<tr>
        <td>${s.people} 人 / ${s.month} 月 / ${s.days} 天<br>
            <span class="dim">${region.name}·${block.name} · ${s.platform}${s.isPlaceholder ? ' · 待替换' : ''}</span></td>
        <td>${money(s.actual)}</td>
        <td>${money(est)}</td>
        <td class="${err > 0 ? 'err-pos' : 'err-neg'}">${err > 0 ? '+' : ''}${(err * 100).toFixed(1)}%</td>
      </tr>`
    };
  });
  const mape = rows.reduce((a, r) => a + Math.abs(r.err), 0) / rows.length;

  document.getElementById('fold-bt').innerHTML = `
    <p class="bt-intro">我们自己没住过，所以不敢说准。下面是拿真实旅居记录去回测的结果 —— 误差最大的一项永远是取暖费和中介费，因为帖子里基本不写。</p>
    <table>
      <thead><tr><th>帖子条件</th><th>帖主实际</th><th>模型估算</th><th>误差</th></tr></thead>
      <tbody>${rows.map((r) => r.html).join('')}</tbody>
    </table>
    <p class="bt-foot">${BACKTEST.length} 个样本，平均绝对误差 <b>${(mape * 100).toFixed(1)}%</b>。
      <span class="dim">我们不宣称精准，只宣称可被检验。</span></p>
  `;
}

/* ---------------- TAB 2 · 怎么过 ---------------- */
const CHIP_GROUPS = [
  { key: 'budgetMode', label: '今天最多花', opts: 'budget' },
  { key: 'weather', label: '天气', opts: [{ v: 'sun', t: '晴' }, { v: 'rain', t: '雨' }] },
  { key: 'hours', label: '能出去多久', opts: [{ v: 2, t: '2 小时' }, { v: 4, t: '半天' }, { v: 8, t: '一整天' }] },
  { key: 'indoor', label: '室内还是室外', opts: [{ v: 'any', t: '都行' }, { v: 'indoor', t: '室内' }, { v: 'outdoor', t: '室外' }] },
  { key: 'dayTrip', label: '跑远一点', opts: [{ v: false, t: '不出城' }, { v: true, t: '出城一日' }] },
  { key: 'meal', label: '要在外面吃', opts: [{ v: true, t: '要吃' }, { v: false, t: '不用' }] }
];

function dayBudgetValue(sel) {
  if (state.budgetMode === 'auto') return Math.max(sel.perDay, 0);
  return Number(state.budgetMode);
}

function renderDay(sel) {
  const budget = dayBudgetValue(sel);

  document.getElementById('dayContext').innerHTML = `
    <div class="ctx-left">
      <span class="ctx-k">现在按</span>
      <strong>${sel.regionName} · ${sel.block.name}</strong>
      <span class="ctx-s">${sel.mode === 'bed' ? '床位' : '整租'} · 住 ${state.days} 天</span>
    </div>
    <div class="ctx-right">
      <div><span>今天可花</span><b>${money(budget)}</b></div>
      <div><span>池子还剩</span><b>${money(sel.pool)}</b></div>
    </div>
    <button class="ctx-link" id="toStay">改条件 ↑</button>
  `;
  const back = document.getElementById('toStay');
  if (back) back.addEventListener('click', () => switchTab('stay'));

  const chips = CHIP_GROUPS.map((g) => {
    let opts;
    if (g.opts === 'budget') {
      opts = [
        { v: 'auto', t: '用结余 ' + money(Math.max(sel.perDay, 0)) },
        { v: '0', t: '¥0' }, { v: '50', t: '¥50' },
        { v: '100', t: '¥100' }, { v: '200', t: '¥200' }
      ];
    } else {
      opts = g.opts;
    }
    const val = state[g.key];
    const btns = opts.map((o) => {
      const on = String(o.v) === String(val) ? ' class="chip on"' : ' class="chip"';
      return `<button${on} data-key="${g.key}" data-v="${o.v}">${o.t}</button>`;
    }).join('');
    return `<div class="chip-row"><span class="chip-label">${g.label}</span>${btns}</div>`;
  }).join('');

  document.getElementById('dayChips').innerHTML = chips;

  document.querySelectorAll('.chip').forEach((el) => {
    el.addEventListener('click', () => {
      const k = el.dataset.key;
      const raw = el.dataset.v;
      const v = raw === 'true' ? true : raw === 'false' ? false : isNaN(raw) || raw === '' ? raw : Number(raw);
      state[k] = v;
      state.alt = 0;
      render();
    });
  });

  const hint = budget <= 0
    ? '预算 0 也能开 —— 下面全是不要钱的。'
    : (budget < sel.perDay ? `比结余少花了 ${money(sel.perDay - budget)}，池子会留着` : '');
  document.getElementById('chipHint').textContent = hint;

  const sol = solveDay({
    regionId: sel.region.id,
    month: state.month,
    budget: budget,
    people: state.people,
    weather: state.weather,
    hours: state.hours,
    indoor: state.indoor,
    dayTrip: state.dayTrip,
    meal: state.meal,
    visited: state.visited,
    excluded: state.excluded,
    alt: state.alt
  });

  renderSolution(sol, sel, budget);
  renderLog();
}

function renderSolution(sol, sel, budget) {
  if (sol.empty) {
    document.getElementById('daySolution').innerHTML = `
      <div class="sol empty">
        <p class="empty-title">按这些条件，${sel.regionName}没有对得上的。</p>
        <p class="empty-body">${sol.why}。<br>放宽一条就有 —— 比如时长放到半天、预算抬到 ¥50、或者把"只室内"取消。</p>
      </div>`;
    return;
  }

  const labels = ['上午', '中午', '下午'];
  const steps = sol.steps.map((s, i) => `
    <li>
      <span class="step-time">${labels[i] || '接着'}</span>
      <span class="step-name">${s.name}</span>
      <span class="step-cost">${s.cost > 0 ? money(s.cost) : '免费'}</span>
      <span class="step-note">${s.note}</span>
    </li>`).join('');

  const backup = sol.backup
    ? `<p class="sol-backup">雨更大就改：${sol.backup.name}（${sol.backup.price ? money(sol.backup.price) : '免费'}）· ${sol.backup.note}</p>`
    : '';

  const alts = (sol.alternatives || []).map((a) =>
    `<div class="alt">
      <span>${a.name}</span>
      <em>${a.cost > 0 ? money(a.cost) : '免费'}</em>
      <button class="mini" data-ban="${a.name}">不去</button>
    </div>`).join('');

  document.getElementById('daySolution').innerHTML = `
    <div class="sol">
      <div class="sol-head">
        <span>今天这么过 · ${sel.regionName}·${sel.block.name}</span>
        <strong>${money(sol.total)}<small>/ 额度 ${money(budget)}</small></strong>
      </div>
      <ol class="steps">${steps}</ol>
      ${backup}
      <p class="sol-why">为什么是这几个：${sol.why || '没有硬条件，按不重复和性价比挑的'}。</p>
      ${sol.warn.length ? `<p class="sol-warn">${sol.warn.join('；')}。</p>` : ''}
      <div class="sol-foot">
        <button id="swap" class="cta-line">换一个</button>
        <button id="done" class="cta-line strong">今天去过了</button>
        <span class="sol-left">还剩 ${money(Math.max(budget - sol.total, 0))} 可以留着</span>
      </div>
    </div>

    <div class="panel alts">
      <p class="alts-h">还可以去（点"不去"就再也不出现）</p>
      ${alts || '<p class="dim">这个区符合条件的都列完了，换个条件试试。</p>'}
    </div>
  `;

  const swap = document.getElementById('swap');
  if (swap) swap.addEventListener('click', () => { state.alt += 1; render(); });

  const done = document.getElementById('done');
  if (done) {
    done.addEventListener('click', () => {
      sol.steps.forEach((s) => {
        if (state.visited.indexOf(s.name) < 0) state.visited.push(s.name);
      });
      state.alt = 0;
      render();
    });
  }

  document.querySelectorAll('[data-ban]').forEach((b) => {
    b.addEventListener('click', () => {
      const n = b.dataset.ban;
      if (state.excluded.indexOf(n) < 0) state.excluded.push(n);
      render();
    });
  });
}

function renderLog() {
  const v = state.visited.map((n) =>
    `<button class="tag-chip" data-unvisit="${n}">${n} ×</button>`).join('');
  const e = state.excluded.map((n) =>
    `<button class="tag-chip bad" data-unban="${n}">${n} ×</button>`).join('');

  document.getElementById('dayLog').innerHTML = `
    <p class="log-h">已经去过 ${state.visited.length} 个，不再给你</p>
    <div class="log-chips">${v || '<span class="dim">还没标记。住到第 20 天，这一栏比省钱重要。</span>'}</div>
    ${state.excluded.length ? `<p class="log-h">不想去 ${state.excluded.length} 个</p><div class="log-chips">${e}</div>` : ''}
  `;

  document.querySelectorAll('[data-unvisit]').forEach((b) => {
    b.addEventListener('click', () => {
      state.visited = state.visited.filter((x) => x !== b.dataset.unvisit);
      render();
    });
  });
  document.querySelectorAll('[data-unban]').forEach((b) => {
    b.addEventListener('click', () => {
      state.excluded = state.excluded.filter((x) => x !== b.dataset.unban);
      render();
    });
  });
}

init();
