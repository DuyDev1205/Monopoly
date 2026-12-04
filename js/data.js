// Dữ liệu bàn cờ: 32 ô, địa danh Việt Nam. Đơn vị tiền: "tr" (triệu đồng).

export const START_MONEY = 2000;
export const SALARY = 200;
export const BAIL = 100;          // phí rời Đảo Hoang
export const ISLAND = 8;          // ô Đảo Hoang
export const FESTIVAL = 16;       // ô Lễ Hội
export const AIRPORT = 24;        // ô Sân Bay
export const AIRPORT_FEE = 50;   // vé máy bay khi bay từ Sân Bay
export const SELL_RATE = 0.5;     // bán cho ngân hàng được 50% giá trị
export const BUYOUT_RATE = 2;     // mua lại tài sản đối thủ: gấp 2 giá trị
export const SIZE = 32;
export const FEST_MAX = 5;        // lễ hội tổ chức lại cùng chỗ: ×2 → ×3 → … tối đa ×5

export const MAPS = ['vn', 'cosmos'];
export const normMap = (m) => (MAPS.includes(m) ? m : 'vn');

export const MAP_META = {
  vn: {
    id: 'vn',
    name: 'Việt Nam',
    short: 'Việt Nam',
    icon: '🇻🇳',
    tag: 'VIỆT NAM · MUA ĐẤT · XÂY NHÀ',
    desc: 'Chu du 32 danh thắng 3 miền, sở hữu cơ ngơi kỳ quan, mở lễ hội và chinh phục ngôi vị Tỷ Phú.',
    resortLabel: 'Khu du lịch',
    landNoun: 'đất',
    landTitle: 'Đất trống',
    buyOnly: 'Chỉ mua đất',
    houseLabel: 'nhà',
    houseTitle: 'Nhà',
    hotelLabel: 'Khách sạn',
    hotelIcon: '🏨',
    startName: 'Xuất Phát',
    islandName: 'Đảo Hoang',
    islandIcon: '🌴',
    islandVerb: 'bị dạt ra',
    bailVerb: 'thuê thuyền rời đảo',
    bailBtnIcon: '⛵',
    cardEscape: 'thẻ cứu hộ',
    festivalName: 'Lễ Hội',
    festivalIcon: '🎆',
    airportName: 'Sân Bay',
    airportIcon: '✈️',
    flyVerb: 'bay',
    flySub: `Bay · ${AIRPORT_FEE}tr`,
    flyFail: 'mua vé máy bay',
    chanceName: 'Cơ Hội',
    chanceIcon: '🧧',
    taxName: 'Thuế',
    taxLog: 'thuế',
    winResorts: 'Độc quyền 4 khu du lịch',
  },
  cosmos: {
    id: 'cosmos',
    name: 'Hệ Mặt Trời',
    short: 'Vũ Trụ',
    icon: '🪐',
    tag: 'VŨ TRỤ · KHÁM PHÁ · HÀNH TINH',
    desc: 'Chinh phục 32 hành tinh, tinh vân & trạm không gian, vượt Hố Đen, mở Siêu Tân Tinh và thống trị Ngân Hà.',
    resortLabel: 'Trạm không gian',
    landNoun: 'hành tinh',
    landTitle: 'Hành tinh trống',
    buyOnly: 'Chỉ chiếm hữu',
    houseLabel: 'căn cứ',
    houseTitle: 'Căn cứ',
    hotelLabel: 'Pháo đài',
    hotelIcon: '🏰',
    startName: 'Trạm Khởi Hành',
    islandName: 'Hố Đen',
    islandIcon: '🕳️',
    islandVerb: 'bị hút vào',
    bailVerb: 'khởi động động cơ thoát Hố Đen',
    bailBtnIcon: '🚀',
    cardEscape: 'động cơ nhảy lượng tử',
    festivalName: 'Siêu Tân Tinh',
    festivalIcon: '💥',
    airportName: 'Cổng Không Gian',
    airportIcon: '🛸',
    flyVerb: 'nhảy không gian',
    flySub: `Nhảy · ${AIRPORT_FEE}tr`,
    flyFail: 'phí nhảy không gian',
    chanceName: 'Lỗ Giun',
    chanceIcon: '🌀',
    taxName: 'Thuế Vũ Trụ',
    taxLog: 'thuế vũ trụ',
    winResorts: 'Độc quyền 4 trạm không gian',
  },
};
export const mapMeta = (m) => MAP_META[normMap(m)];

export const GROUPS = {
  brown:  { name: 'Miền Tây',          color: '#8457d6', house: 50 },
  sky:    { name: 'Nam Bộ',            color: '#4fb3e3', house: 50 },
  pink:   { name: 'Biển miền Trung',   color: '#d9539e', house: 100 },
  orange: { name: 'Tây Nguyên',        color: '#f08a24', house: 100 },
  red:    { name: 'Di sản',            color: '#e03b3b', house: 150 },
  yellow: { name: 'Đường thiên lý',    color: '#e8b512', house: 150 },
  green:  { name: 'Miền Bắc',          color: '#2f9e5b', house: 200 },
  navy:   { name: 'Đô thị',            color: '#2741a8', house: 200 },
};

const COSMOS_GROUP_NAMES = {
  brown:  'Hành Tinh Đá',
  sky:    'Vành Đai Đỏ',
  pink:   'Vệ Tinh Băng',
  orange: 'Khí Khổng Lồ',
  red:    'Băng Khổng Lồ',
  yellow: 'Chòm Sao Sáng',
  green:  'Tinh Vân',
  navy:   'Thái Dương Hệ',
};

export const MAP_GROUPS = {
  vn: Object.fromEntries(Object.entries(GROUPS).map(([k, v]) => [k, { ...v }])),
  cosmos: Object.fromEntries(Object.entries(GROUPS).map(([k, v]) => [k, { ...v, name: COSMOS_GROUP_NAMES[k] || v.name }])),
};

// Hệ số giá thuê theo cấp: [đất trống, 1 nhà, 2 nhà, 3 nhà, công trình]
const RENT_MULT = [1, 5, 14, 30, 50];
const r5 = (x) => (x < 20 ? x : Math.round(x / 5) * 5);
function rents(price) {
  const base = Math.max(4, Math.round(price * 0.1));
  return RENT_MULT.map((m) => r5(base * m));
}

const C = (name, group, price, icon) => ({ type: 'city', name, group, price, rent: rents(price), icon });
const R = (name, icon) => ({ type: 'resort', name, price: 200, icon });
const chance = () => ({ type: 'chance', name: 'Cơ Hội', icon: '🧧' });

// Bố cục theo kiểu Business Tour: khu nghỉ dưỡng ven biển ở ô 4, 14, 18, 25; Cơ Hội giữa 3 cạnh; Thuế giữa 2 đô thị.
export const BOARD = [
  { type: 'start', name: 'Xuất Phát', icon: '🏁' },          // 0
  C('Cà Mau', 'brown', 60, '🦀'),
  C('Bạc Liêu', 'brown', 60, '🎻'),
  C('Cần Thơ', 'brown', 80, '🛶'),
  R('Phú Quốc', '🏝️'),                                        // 4: biển
  C('Vĩnh Long', 'sky', 100, '🍊'),
  C('Bình Phước', 'sky', 100, '🌳'),
  C('Vũng Tàu', 'sky', 120, '🏖️'),
  { type: 'island', name: 'Đảo Hoang', icon: '🌴' },         // 8
  C('Phan Thiết', 'pink', 140, '🐟'),
  C('Nha Trang', 'pink', 140, '🌊'),
  C('Quy Nhơn', 'pink', 160, '⛱️'),
  chance(),                                                  // 12
  C('Đà Lạt', 'orange', 180, '🌸'),
  R('Mũi Né', '🏜️'),                                          // 14: biển
  C('Buôn Ma Thuột', 'orange', 200, '☕'),
  { type: 'festival', name: 'Lễ Hội', icon: '🎆' },          // 16
  C('Hội An', 'red', 220, '🏮'),
  R('Côn Đảo', '🐢'),                                         // 18: biển
  C('Huế', 'red', 240, '🏛️'),
  chance(),                                                  // 20
  C('Đà Nẵng', 'yellow', 260, '🐉'),
  C('Vinh', 'yellow', 260, '🌾'),
  C('Ninh Bình', 'yellow', 280, '⛰️'),
  { type: 'airport', name: 'Sân Bay', icon: '✈️' },          // 24
  R('Cát Bà', '🐒'),                                          // 25: biển
  C('Sa Pa', 'green', 300, '🏔️'),
  C('Hạ Long', 'green', 320, '🛳️'),
  chance(),                                                  // 28
  C('TP. Hồ Chí Minh', 'navy', 360, '🏙️'),
  { type: 'tax', name: 'Thuế', icon: '💸' },                 // 30
  C('Hà Nội', 'navy', 400, '🐢'),
];

const COSMOS_TILES = [
  ['Trạm Khởi Hành', '🚀'],   // 0: start
  ['Sao Thủy', '☿️'],         // 1
  ['Sao Kim', '🌕'],          // 2
  ['Mặt Trăng', '🌙'],        // 3
  ['Trạm Europa', '🛰️'],      // 4: resort
  ['Sao Hỏa', '🔴'],          // 5
  ['Ceres', '☄️'],            // 6
  ['Sao Diêm Vương', '❄️'],   // 7
  ['Hố Đen', '🕳️'],           // 8: island
  ['Titan', '🪐'],            // 9
  ['Ganymede', '🌑'],         // 10
  ['Enceladus', '💠'],        // 11
  ['Lỗ Giun', '🌀'],          // 12: chance
  ['Sao Mộc', '🟠'],          // 13
  ['Trạm Phobos', '🛰️'],      // 14: resort
  ['Sao Thổ', '🪐'],          // 15
  ['Siêu Tân Tinh', '💥'],    // 16: festival
  ['Sao Thiên Vương', '🔵'],  // 17
  ['Trạm Orion', '🛰️'],       // 18: resort
  ['Sao Hải Vương', '🌊'],    // 19
  ['Lỗ Giun', '🌀'],          // 20: chance
  ['Thiên Lang', '⭐'],       // 21
  ['Bắc Đẩu', '✨'],          // 22
  ['Chức Nữ', '🌟'],          // 23
  ['Cổng Không Gian', '🛸'],  // 24: airport
  ['Trạm Nebula', '🛰️'],      // 25: resort
  ['Tinh Vân Lạp Hộ', '🌌'],  // 26
  ['Thiên Hà Tiên Nữ', '🌀'], // 27
  ['Lỗ Giun', '🌀'],          // 28: chance
  ['Trái Đất', '🌍'],         // 29
  ['Thuế Vũ Trụ', '⚡'],      // 30: tax
  ['Mặt Trời', '☀️'],         // 31
];

export const MAP_BOARDS = {
  vn: BOARD.map((t) => ({ ...t })),
  cosmos: BOARD.map((t, i) => ({ ...t, name: COSMOS_TILES[i][0], icon: COSMOS_TILES[i][1] })),
};

// Thuê khu du lịch theo số khu đang sở hữu
export const RESORT_RENT = [0, 50, 100, 200, 400];
// Thuế: % tổng giá trị tài sản (đất + nhà)
export const TAX_RATE = 0.1;
export const TAX_MIN = 50;

export const GROUP_TILES = {};
BOARD.forEach((t, i) => { if (t.type === 'city') (GROUP_TILES[t.group] ||= []).push(i); });
export const RESORTS = BOARD.map((t, i) => (t.type === 'resort' ? i : -1)).filter((i) => i >= 0);
// Thành phố trên từng cạnh bàn cờ
export const SIDES = [0, 1, 2, 3].map((s) => {
  const out = [];
  for (let i = s * 8 + 1; i < s * 8 + 8; i++) if (BOARD[i].type === 'city') out.push(i);
  return out;
});

// Chi phí xây cấp `lvl` (1..3 nhà, 4 = công trình) cho thành phố
export function levelCost(tile, lvl) {
  const h = GROUPS[tile.group].house;
  return lvl === 4 ? h * 3 : h;
}

// Thẻ Cơ Hội. kind: money | move | moveBy | island | freeCard | repairs | payEach | collectEach | nearestResort | festival | travel
export const CARDS = [
  { text: 'Về thẳng Xuất Phát, nhận lương 200tr.', kind: 'move', to: 0 },
  { text: 'Bay ra Hà Nội dự hội nghị. Qua Xuất Phát được nhận lương.', kind: 'move', to: 31 },
  { text: 'Du lịch phố cổ Hội An. Qua Xuất Phát được nhận lương.', kind: 'move', to: 17 },
  { text: 'Ra Sân Bay — lượt sau được bay tới ô bất kỳ.', kind: 'move', to: AIRPORT },
  { text: 'Đi tới Lễ Hội. Qua Xuất Phát được nhận lương.', kind: 'move', to: FESTIVAL },
  { text: 'Tổ chức Lễ Hội ngay tại một thành phố của bạn.', kind: 'hostFest' },
  { text: 'Phá nhà! Chọn một nhà của đối thủ để phá bỏ (không áp dụng với khách sạn).', kind: 'demolish' },
  { text: 'Đốt nhà! Chọn một nhà của đối thủ, nhà bị giảm 1 cấp (không áp dụng với khách sạn).', kind: 'burn' },
  { text: 'Đi nghỉ ở khu du lịch gần nhất.', kind: 'nearestResort' },
  { text: 'Kẹt xe, lùi lại 3 ô.', kind: 'moveBy', n: -3 },
  { text: 'Lạc đường ra Đảo Hoang! Không qua Xuất Phát.', kind: 'island' },
  { text: 'Thẻ cứu hộ: rời Đảo Hoang miễn phí (giữ lại dùng sau).', kind: 'freeCard' },
  { text: 'Trúng xổ số kiến thiết, nhận 150tr.', kind: 'money', amount: 150 },
  { text: 'Thưởng Tết cuối năm, nhận 100tr.', kind: 'money', amount: 100 },
  { text: 'Được mùa sầu riêng, nhận 100tr.', kind: 'money', amount: 100 },
  { text: 'Ngân hàng trả cổ tức, nhận 50tr.', kind: 'money', amount: 50 },
  { text: 'Lì xì Tết! Mỗi người mừng tuổi bạn 20tr.', kind: 'collectEach', amount: 20 },
  { text: 'Được bầu làm trưởng thôn, khao mỗi người 30tr.', kind: 'payEach', amount: 30 },
  { text: 'Chạy quá tốc độ trên cao tốc, phạt 30tr.', kind: 'money', amount: -30 },
  { text: 'Đóng viện phí, trả 100tr.', kind: 'money', amount: -100 },
  { text: 'Đóng học phí cho con, trả 50tr.', kind: 'money', amount: -50 },
  { text: 'Ủng hộ đồng bào vùng lũ, trả 60tr.', kind: 'money', amount: -60 },
  { text: 'Sửa sang nhà cửa: 20tr mỗi nhà, 80tr mỗi khách sạn.', kind: 'repairs', house: 20, landmark: 80 },
];

const COSMOS_CARD_TEXTS = [
  'Quay về Trạm Khởi Hành, nhận tiếp tế 200tr.',
  'Du hành tới Mặt Trời thu hoạch năng lượng. Qua Trạm Khởi Hành được nhận lương.',
  'Thám hiểm Sao Thiên Vương. Qua Trạm Khởi Hành được nhận lương.',
  'Vào Cổng Không Gian — lượt sau được nhảy tới ô bất kỳ.',
  'Tiến tới Siêu Tân Tinh. Qua Trạm Khởi Hành được nhận lương.',
  'Kích hoạt Siêu Tân Tinh ngay tại một hành tinh của bạn.',
  'Mưa thiên thạch! Chọn một căn cứ của đối thủ để phá hủy (không áp dụng với Pháo đài).',
  'Bão mặt trời! Chọn một căn cứ của đối thủ, công trình bị giảm 1 cấp (không áp dụng với Pháo đài).',
  'Cập bến Trạm Không Gian gần nhất.',
  'Bão từ trường, tàu bị đẩy lùi 3 ô.',
  'Bị lực hút kéo thẳng vào Hố Đen! Không qua Trạm Khởi Hành.',
  'Động cơ nhảy lượng tử: thoát Hố Đen miễn phí (giữ lại dùng sau).',
  'Khai thác được mỏ tinh thể quý, nhận 150tr.',
  'Liên Minh Ngân Hà thưởng ngân sách khám phá, nhận 100tr.',
  'Thu hoạch năng lượng sao băng, nhận 100tr.',
  'Ngân hàng Vũ Trụ trả cổ tức năng lượng, nhận 50tr.',
  'Phát hiện tín hiệu văn minh cổ! Mỗi phi hành gia đóng góp 20tr.',
  'Được bầu làm Chỉ Huy Hạm Đội, khao mỗi người 30tr.',
  'Vượt tốc độ ánh sáng trái phép, bị phạt 30tr.',
  'Sửa chữa vỏ tàu vũ trụ khẩn cấp, trả 100tr.',
  'Nạp nhiên liệu phản vật chất cho hạm đội, trả 50tr.',
  'Tài trợ trạm cứu hộ ngoài quỹ đạo, trả 60tr.',
  'Bảo trì thuộc địa: 20tr mỗi căn cứ, 80tr mỗi Pháo đài.',
];

export const MAP_CARDS = {
  vn: CARDS.map((c) => ({ ...c })),
  cosmos: CARDS.map((c, i) => ({ ...c, text: COSMOS_CARD_TEXTS[i] || c.text })),
};

export const PLAYER_COLORS = ['#e5383b', '#2f6fde', '#2a9d5c', '#f2a516'];
export const PLAYER_TOKENS = ['🛵', '🐃', '🚤', '🐓'];
export const WIN_LABEL = {
  last: 'Người trụ lại cuối cùng',
  groups: 'Độc quyền 3 vùng',
  side: 'Độc chiếm một cạnh bàn cờ',
  resorts: 'Độc quyền 4 khu du lịch',
  time: 'Giàu nhất khi hết giờ',
};

export const boardOf = (m) => MAP_BOARDS[normMap(m)];
export const groupsOf = (m) => MAP_GROUPS[normMap(m)];
export const cardsOf = (m) => MAP_CARDS[normMap(m)];
export const winLabelOf = (m, reason) => (reason === 'resorts' ? mapMeta(m).winResorts : WIN_LABEL[reason]);

// Đồng bộ bản đồ đang hiển thị (BOARD / GROUPS / CARDS / WIN_LABEL) cho giao diện hiện tại
export function syncActiveMap(m) {
  const id = normMap(m);
  const srcB = MAP_BOARDS[id], srcG = MAP_GROUPS[id], srcC = MAP_CARDS[id];
  for (let i = 0; i < BOARD.length; i++) {
    BOARD[i].name = srcB[i].name;
    BOARD[i].icon = srcB[i].icon;
  }
  Object.keys(GROUPS).forEach((g) => { GROUPS[g].name = srcG[g].name; });
  for (let i = 0; i < CARDS.length; i++) CARDS[i].text = srcC[i].text;
  WIN_LABEL.resorts = MAP_META[id].winResorts;
  return id;
}

// Ảnh icon 3D (Fluent Emoji 3D của Microsoft, giấy phép MIT) — assets/icons/<tên>.webp
export const ICONS = {
  '🏁': 'start', '🦀': 'crab', '🎻': 'violin', '🧧': 'envelope', '🛶': 'canoe', '🏝️': 'island', '🍊': 'tangerine',
  '🥥': 'coconut', '🌴': 'palm', '🏖️': 'beach', '🐟': 'fish', '🌊': 'wave', '🏜️': 'desert', '🌸': 'blossom',
  '☕': 'coffee', '🎆': 'fireworks', '⛱️': 'umbrella', '🏮': 'lantern', '🦇': 'bat', '🏛️': 'classical', '🐉': 'dragon',
  '🌾': 'rice', '✈️': 'airplane', '⛰️': 'mountain', '🏔️': 'snowmountain', '🛳️': 'ship', '🐒': 'monkey', '💸': 'money',
  '🏙️': 'city', '🐢': 'turtle', '🛵': 'scooter', '🐃': 'buffalo', '🚤': 'speedboat', '🐓': 'rooster', '🛟': 'buoy',
  '🌳': 'tree', '🏆': 'trophy', '🎲': 'die', '💥': 'boom', '🔥': 'fire',
};
