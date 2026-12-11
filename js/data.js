/**
 * 旅居账本 · 数据层
 * 全部内联，不用 fetch —— 现场断网、双击 index.html 也能跑
 *
 * 粒度：区 → 板块 → 房源。区这一级装不下差异（官渡两居 1200–2300）。
 * 置信度：实测（自采/政策原文）| 推算（多源交叉）| 估算（单源或缺失降级）
 */

const DATA_SOURCES = {
  rent:    { type: '公开挂牌',  date: '2026-12-05', confidence: '推算', note: '58同城/安居客按板块抓的挂牌中位数，剔除明显虚假低价' },
  bed:     { type: '平台报价',  date: '2026-12-06', confidence: '推算', note: '青旅床位与短租日均价，携程/美团交叉' },
  price:   { type: '本地实采',  date: '2026-12-06', confidence: '实测', note: '官渡区农贸市场 12 类食材均价' },
  utility: { type: '政策价',    date: '2026-11-30', confidence: '实测', note: '昆明市发改委居民水电气价' },
  medical: { type: '政策',      date: '2026-10-15', confidence: '实测', note: '云南省医保局异地就医直接结算' },
  season:  { type: '行情观察',  date: '2026-12-01', confidence: '推算', note: '候鸟流入周期 + 淡旺季挂牌价差' },
  poi:     { type: '地图/点评', date: '2026-12-08', confidence: '推算', note: '门票与人均来自官方页与大众点评，距离按步行估算' },
  hidden:  { type: '访谈归纳',  date: '2026-12-07', confidence: '估算', note: '中介费/押金/退租损失，无公开数据' }
};

// 季节系数（昆明）：12/1/2 避寒旺季，11 月最淡
const SEASON_FACTOR = {
  1: 1.16, 2: 1.15, 3: 1.05, 4: 1.04,
  5: 0.95, 6: 0.94, 7: 0.90, 8: 0.90,
  9: 0.95, 10: 0.97, 11: 0.80, 12: 1.15
};

// 伙食单价（元/人/天）
const FOOD_RATE = { full: 21, half: 32, out: 45 };

// 青旅床位 / 天（单人穷游档）
const BED_RATE = { guandu: 45, chenggong: 40, oldtown: 55 };

const ROOM_LABEL = { single: '单间 / 合租', one: '一居', two: '两居', three: '三居' };

// 人数 → 默认房型
function roomForPeople(n) {
  if (n <= 1) return 'single';
  if (n === 2) return 'one';
  if (n === 3) return 'two';
  return 'three';
}

const REGIONS = [
  {
    id: 'guandu',
    name: '官渡',
    tagline: '老昆明的烟火气，住得像本地人',
    desc: '房子偏旧，但菜场密、米线便宜。古镇白天是游客，傍晚是本地人遛弯的地方。地铁 1 号线到主城 25 分钟。',
    cover: 'img/guandu.jpg',
    fit: ['爱吃', '想住得像本地人', '不挑房子新旧'],
    unfit: ['要新小区', '要绝对安静', '出门就想逛商场'],
    blocks: [
      {
        id: 'guanshang', name: '关上',
        tagline: '菜场最密，地铁最远',
        desc: '关上老小区多，两居能压到 1200。菜场、卤味、米线全在楼下，但去地铁得公交接驳 18 分钟。',
        fit: ['爱逛早市', '预算压到最低'],
        unfit: ['每天要坐地铁', '要新房子'],
        rent: { single: 550, one: 850, two: 1200, three: 1500 },
        metro: { name: '地铁 1 号线（公交接驳）', min: 18 },
        market: { name: '关上农贸市场', min: 6 },
        super: { name: '超市（关上中路）', min: 5 },
        hospital: { name: '区医院', min: 15 },
        priceIndex: 0.97, elecFactor: 1.00,
        listings: [
          { title: '关通路 · 自建房单间', room: 'single', rent: 550, pay: '押一付一', metroMin: 18, note: '公用厨房，房东直租' },
          { title: '关兴路 · 步梯两居', room: 'two', rent: 1200, pay: '押一付三', metroMin: 15, note: '老小区，5 楼无电梯' }
        ]
      },
      {
        id: 'guzhen', name: '官渡古镇',
        tagline: '游客白天来，晚上是本地人',
        desc: '古镇边的老社区，房租中等，走路到省博和古镇。夜里八点后游客散了，广场上是跳操和遛狗的。',
        fit: ['走路就看得到东西', '喜欢夜里有烟火'],
        unfit: ['怕吵', '要电梯房'],
        rent: { single: 600, one: 950, two: 1350, three: 1650 },
        metro: { name: '地铁 1 号线', min: 12 },
        market: { name: '古镇农贸市场', min: 8 },
        super: { name: '超市（古镇口）', min: 6 },
        hospital: { name: '区医院', min: 12 },
        priceIndex: 1.00, elecFactor: 1.00,
        listings: [
          { title: '古镇旁 · 一居带小院', room: 'one', rent: 950, pay: '押一付三', metroMin: 12, note: '一楼，潮' },
          { title: '古镇社区 · 两居', room: 'two', rent: 1350, pay: '押一付三', metroMin: 10, note: '带电梯' }
        ]
      },
      {
        id: 'shijicheng', name: '世纪城',
        tagline: '出门 4 分钟上地铁，超市商场都有',
        desc: '大盘社区，配套最全，比关上贵 450。想省时间、要电梯和商场，多花这点就值。',
        fit: ['每天要进主城', '要电梯和商场', '带家人'],
        unfit: ['预算最紧', '想住老街'],
        rent: { single: 750, one: 1150, two: 1650, three: 2100 },
        metro: { name: '地铁 1 号线 世纪城站', min: 4 },
        market: { name: '世纪城菜市场', min: 10 },
        super: { name: '商场地下超市', min: 3 },
        hospital: { name: '三甲医院', min: 10 },
        priceIndex: 1.02, elecFactor: 1.00,
        listings: [
          { title: '世纪城 · 两居带电梯', room: 'two', rent: 1650, pay: '押一付三', metroMin: 4, note: '小区内，物业好' },
          { title: '世纪城 · 合租单间', room: 'single', rent: 750, pay: '押一付一', metroMin: 5, note: '三室合租，含水电' }
        ]
      },
      {
        id: 'wujiaba', name: '巫家坝',
        tagline: '新，贵，配套还没长出来',
        desc: '老机场改的新区，房子最新最贵，但菜场、学校、公交还在补。适合不介意走远一点的人。',
        fit: ['要新房', '不常做饭'],
        unfit: ['要菜场和烟火', '预算有限'],
        rent: { single: 900, one: 1500, two: 2300, three: 2900 },
        metro: { name: '地铁（新区站点）', min: 8 },
        market: { name: '临时菜市', min: 15 },
        super: { name: '便利超市', min: 12 },
        hospital: { name: '三甲医院', min: 18 },
        priceIndex: 1.06, elecFactor: 1.02,
        listings: [
          { title: '巫家坝 · 新盘两居', room: 'two', rent: 2300, pay: '押二付三', metroMin: 8, note: '精装，含物业' }
        ]
      }
    ],
    eat: [
      { name: '小锅米线', price: 12, hours: 0.8, meal: true, note: '早上一碗，全天不饿' },
      { name: '卤饵丝', price: 10, hours: 0.8, meal: true, note: '本地人早饭的另一半' },
      { name: '老小区烧烤', price: 45, hours: 1.5, meal: true, note: '人均 45，游客找不到' },
      { name: '菌子火锅', price: 180, hours: 2, meal: true, season: [6, 7, 8, 9, 10], note: '雨季才有，冬天点不到新鲜的' }
    ],
    play: [
      { name: '官渡古镇', price: 0, hours: 2, indoor: false, note: '八点后游客走了，剩下是本地人' },
      { name: '云南省博物馆', price: 0, hours: 3, indoor: true, note: '免费，周一闭馆，下雨首选' },
      { name: '宝华寺', price: 0, hours: 1, indoor: false, note: '一个小时够了' },
      { name: '关上早市', price: 0, hours: 1, indoor: false, note: '六点半的菜场，比任何景点都像本地' },
      { name: '滇池边骑车', price: 40, hours: 3, indoor: false, note: '租车 20 一天，风大带外套' },
      { name: '古镇夜市', price: 30, hours: 1.5, indoor: false, note: '九点后才是夜市' }
    ],
    trip: [
      { name: '石林一日', price: 180, hours: 8, indoor: false, note: '高铁 + 门票，来回一整天' },
      { name: '抚仙湖一日', price: 220, hours: 8, indoor: false, note: '高铁 40 分钟，水比滇池清' }
    ]
  },

  {
    id: 'chenggong',
    name: '呈贡',
    tagline: '新、便宜、安静，花比菜场热闹',
    desc: '新小区多、街道宽而空，租金三个区最低。地铁一条线串起大学城、斗南和主城，代价是去哪儿都要 40 分钟。',
    cover: 'img/chenggong.jpg',
    fit: ['预算最紧', '要安静写东西', '喜欢花'],
    unfit: ['要夜生活', '要老城味道', '想走路就到'],
    blocks: [
      {
        id: 'cg_old', name: '呈贡老城',
        tagline: '全区最便宜，像县城',
        desc: '老县城，物价低、房租低，生活气息足。但离地铁 14 分钟，进主城 45 分钟。',
        fit: ['预算最紧', '长住省钱'],
        unfit: ['天天进主城', '要新小区'],
        rent: { single: 450, one: 700, two: 900, three: 1150 },
        metro: { name: '地铁 1 号线（公交接驳）', min: 14 },
        market: { name: '呈贡农贸市场', min: 5 },
        super: { name: '超市（老街）', min: 6 },
        hospital: { name: '区医院', min: 12 },
        priceIndex: 0.90, elecFactor: 0.98,
        listings: [
          { title: '老街 · 自建房单间', room: 'single', rent: 450, pay: '押一付一', metroMin: 14, note: '全区最便宜的一档' },
          { title: '老街 · 两居', room: 'two', rent: 900, pay: '押一付三', metroMin: 12, note: '步梯 4 楼' }
        ]
      },
      {
        id: 'cg_campus', name: '大学城',
        tagline: '新、安静、吃饭便宜',
        desc: '学校周边，吃的便宜、街道新。放假期间很空，有人喜欢有人怕。',
        fit: ['写东西要安静', '吃食堂周边'],
        unfit: ['要热闹', '要夜生活'],
        rent: { single: 500, one: 800, two: 1050, three: 1350 },
        metro: { name: '地铁 1 号线 大学城站', min: 6 },
        market: { name: '雨花菜市', min: 9 },
        super: { name: '大学城超市', min: 4 },
        hospital: { name: '区医院', min: 15 },
        priceIndex: 0.92, elecFactor: 1.00,
        listings: [
          { title: '雨花毓秀 · 合租单间', room: 'single', rent: 500, pay: '押一付一', metroMin: 6, note: '含宽带' },
          { title: '大学城 · 两居', room: 'two', rent: 1050, pay: '押一付三', metroMin: 7, note: '新小区' }
        ]
      },
      {
        id: 'cg_duannan', name: '斗南',
        tagline: '花比菜场热闹，地铁 3 分钟',
        desc: '花市边，晚上八点后最热闹。地铁近，但菜场和超市要走远一点。',
        fit: ['喜欢花', '要地铁近'],
        unfit: ['怕吵（凌晨有货车）', '要菜场在楼下'],
        rent: { single: 520, one: 850, two: 1150, three: 1450 },
        metro: { name: '地铁 1 号线 斗南站', min: 3 },
        market: { name: '斗南菜市', min: 12 },
        super: { name: '超市（花卉市场旁）', min: 8 },
        hospital: { name: '区医院', min: 16 },
        priceIndex: 0.94, elecFactor: 1.00,
        listings: [
          { title: '斗南 · 两居', room: 'two', rent: 1150, pay: '押一付三', metroMin: 3, note: '花市旁，凌晨有货车声' },
          { title: '七彩云南第壹城 · 单间', room: 'single', rent: 520, pay: '押一付一', metroMin: 9, note: '公寓，含物业' }
        ]
      }
    ],
    eat: [
      { name: '大学城米线', price: 12, hours: 0.8, meal: true, note: '学生价，量足' },
      { name: '鲜花饼', price: 8, hours: 0.5, meal: false, note: '现烤的才好吃' },
      { name: '花市小吃', price: 25, hours: 1, meal: true, note: '夜市摊，晚上才出' },
      { name: '汽锅鸡', price: 60, hours: 1.5, meal: true, note: '两人一份刚好' }
    ],
    play: [
      { name: '斗南花市', price: 30, hours: 2, indoor: false, note: '晚上八点后最热闹，一把玫瑰 10–15' },
      { name: '捞鱼河湿地', price: 0, hours: 3, indoor: false, season: [11, 12, 1, 2, 3], note: '免费，冬天有海鸥' },
      { name: '洛龙公园', price: 0, hours: 1.5, indoor: false, note: '本地人遛娃的地方' },
      { name: '春融街商场', price: 0, hours: 2, indoor: true, note: '下雨就这儿，不花钱也能坐' }
    ],
    trip: [
      { name: '抚仙湖一日', price: 220, hours: 8, indoor: false, note: '高铁 40 分钟，水比滇池清' },
      { name: '弥勒泡温泉', price: 300, hours: 8, indoor: true, note: '高铁一小时，当天来回' }
    ]
  },

  {
    id: 'oldtown',
    name: '主城老区',
    tagline: '什么都走得到，代价是都贵一点',
    desc: '翠湖、文林街、篆新菜场全在步行圈里，不用买车也不用挤地铁。房子最老、最贵。',
    cover: 'img/oldtown.jpg',
    fit: ['不想坐车', '看病要方便', '只住一个月以内'],
    unfit: ['预算紧', '要新房', '怕吵'],
    blocks: [
      {
        id: 'old_south', name: '环城南路',
        tagline: '主城最便宜的一档，5 分钟到地铁',
        desc: '老小区密集，房租在主城里算低，但房子旧、没电梯的多。',
        fit: ['预算有限又想住主城', '要地铁'],
        unfit: ['要电梯', '怕老房子'],
        rent: { single: 700, one: 1200, two: 1700, three: 2100 },
        metro: { name: '地铁（环城南路）', min: 5 },
        market: { name: '社区菜市', min: 10 },
        super: { name: '超市', min: 4 },
        hospital: { name: '三甲医院', min: 8 },
        priceIndex: 1.06, elecFactor: 1.08,
        listings: [
          { title: '环城南路 · 步梯两居', room: 'two', rent: 1700, pay: '押一付三', metroMin: 5, note: '6 楼无电梯' },
          { title: '环城南路 · 合租单间', room: 'single', rent: 700, pay: '押一付一', metroMin: 5, note: '三室合租' }
        ]
      },
      {
        id: 'old_zhuangxin', name: '篆新',
        tagline: '菜场天花板在楼下',
        desc: '篆新农贸市场是昆明最猛的菜场，走 1 分钟。房租中上，生活极方便。',
        fit: ['爱做饭', '要菜场在楼下'],
        unfit: ['预算紧', '要新小区'],
        rent: { single: 750, one: 1350, two: 1950, three: 2400 },
        metro: { name: '地铁（需步行）', min: 9 },
        market: { name: '篆新农贸市场', min: 1 },
        super: { name: '超市（新闻路）', min: 7 },
        hospital: { name: '三甲医院', min: 6 },
        priceIndex: 1.10, elecFactor: 1.06,
        listings: [
          { title: '新闻路 · 两居', room: 'two', rent: 1950, pay: '押一付三', metroMin: 9, note: '老小区，菜场在楼下' }
        ]
      },
      {
        id: 'old_cuihu', name: '翠湖',
        tagline: '走得到翠湖，也走得到医院',
        desc: '最贵的一档。翠湖、文林街、云大都在步行圈，医疗和咖啡最密。',
        fit: ['不坐车', '要医院近', '短住一个月'],
        unfit: ['预算紧', '怕游客多'],
        rent: { single: 800, one: 1500, two: 2300, three: 2800 },
        metro: { name: '地铁（需步行）', min: 12 },
        market: { name: '翠湖菜市', min: 8 },
        super: { name: '超市（文林街）', min: 9 },
        hospital: { name: '三甲医院', min: 5 },
        priceIndex: 1.14, elecFactor: 1.06,
        listings: [
          { title: '文林街 · 一居', room: 'one', rent: 1500, pay: '押一付三', metroMin: 12, note: '老房子，安静' },
          { title: '翠湖 · 两居', room: 'two', rent: 2300, pay: '押二付三', metroMin: 12, note: '带电梯' }
        ]
      }
    ],
    eat: [
      { name: '过桥米线', price: 35, hours: 1, meal: true, note: '老字号，一碗管一天' },
      { name: '文林街咖啡', price: 35, hours: 2, meal: false, note: '云南豆产地喝最便宜' },
      { name: '篆新小吃', price: 20, hours: 1, meal: true, note: '菜场里的小吃摊' },
      { name: '家常菜馆', price: 50, hours: 1.5, meal: true, note: '人均 50，本地人聚餐的店' }
    ],
    play: [
      { name: '翠湖', price: 0, hours: 2, indoor: false, note: '免费，11–3 月有海鸥' },
      { name: '文林街', price: 0, hours: 1.5, indoor: false, note: '咖啡最密的一条街' },
      { name: '南屏街 · 金马坊', price: 0, hours: 2, indoor: false, note: '夜里更热闹' },
      { name: '圆通山', price: 20, hours: 2, indoor: false, season: [3, 4], note: '三月樱花，平时是动物园' },
      { name: '云南省图书馆', price: 0, hours: 3, indoor: true, note: '免费，能坐一整天' }
    ],
    trip: [
      { name: '石林一日', price: 180, hours: 8, indoor: false, note: '高铁 + 门票，来回一整天' },
      { name: '弥勒泡温泉', price: 300, hours: 8, indoor: true, note: '高铁一小时，当天来回' }
    ]
  }
];

const DEFAULTS = {
  people: 2,
  budget: 11000,      // 总预算，不是月预算
  month: 12,
  days: 60,
  cooking: 'full',    // full | half | out
  room: 'one',        // single | one | two | three
  chronic: false,
  commute: false,
  lodging: 'auto',    // auto | rent | bed
  levers: [],
  regionId: 'chenggong',
  blockId: 'cg_campus'
};

/**
 * 回测样本：真实旅居记录 vs 模型
 * ⚠️ 占位数据，等真实帖子替换。actual 为帖主自述月支出。
 */
const BACKTEST = [
  {
    id: 'p1', platform: '小红书',
    people: 2, month: 12, days: 60, cooking: 'full', room: 'two', chronic: false, commute: false,
    regionId: 'guandu', blockId: 'guzhen',
    actual: 3765, rentStated: 1500,
    note: '【待替换】帖主自述两人两月，含房租 1500/月，自己做饭', isPlaceholder: true
  },
  {
    id: 'p2', platform: '小红书',
    people: 1, month: 9, days: 30, cooking: 'out', room: 'single', chronic: false, commute: false,
    regionId: 'chenggong', blockId: 'cg_old',
    actual: 2600, rentStated: 900,
    note: '【待替换】一人一月，全外食，单间 900', isPlaceholder: true
  },
  {
    id: 'p3', platform: '公众号',
    people: 2, month: 3, days: 90, cooking: 'half', room: 'two', chronic: true, commute: false,
    regionId: 'oldtown', blockId: 'old_south',
    actual: 5200, rentStated: 2200,
    note: '【待替换】夫妻两人三月，半开火，主城老区', isPlaceholder: true
  }
];
