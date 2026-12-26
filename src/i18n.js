// English / Simplified Chinese display language support.
//
// `t(englishText, vars)` looks up an English phrase in the Chinese dictionary
// and interpolates {placeholders}. Static DOM text is also translated by a
// MutationObserver on the HUD, so every menu/button/label rendered by a scene
// switches language without each scene needing a translation key map. Card,
// track and reward text are localized by their own data getters.

let currentLanguage = 'en';
let observer = null;

const ZH = {
  // Shared controls and navigation
  'Back': '返回',
  'Back to collection': '返回收藏',
  'Toggle sound': '切换声音',
  'Pause': '暂停',
  'Open garage': '打开车库',
  'Open collection': '打开收藏',
  'Open settings': '打开设置',
  'Settings': '设置',
  'Garage': '车库',
  'Collection': '收藏',
  'Start': '开始',
  'Skip': '跳过',
  'owned': '已拥有',
  'YOU': '你',
  'CardShift Racing': 'CardShift Racing',

  // Title
  'COLLECT · SHIFT · RACE': '收集 · 变形 · 竞速',
  'Collect the card. Shift the ride. Own the night.': '收集卡牌，切换座驾，主宰夜晚。',
  'Tap Start to race · Collection to browse · Garage for your cars · Settings to customise': '点按开始比赛 · 收藏浏览卡牌 · 车库查看赛车 · 设置调整选项',
  'Press Enter or Space to start · C Collection · G Garage · S Settings': '按回车或空格开始 · C 收藏 · G 车库 · S 设置',

  // Card select
  'SIX LAUNCH CARDS · FIVE TRACKS · 6 CARS': '六张首发卡牌 · 五条赛道 · 6 辆赛车',
  'Choose your card': '选择你的卡牌',
  'Six cards. Five circuits. Pick your ride and track.': '六张卡牌，五条赛道。选择座驾与赛道。',
  'TRACK': '赛道',
  'Race track': '比赛赛道',
  'T cycles': 'T 切换',
  'Shift into gear': '发动引擎',
  'Speed': '速度',
  'Accel': '加速',
  'Handling': '操控',
  'Boost': '冲刺',
  'Neon City': '霓虹之城',
  'Sakura Valley': '樱花山谷',
  'Clockwork Factory': '钟表工厂',
  'Candy Wonderland': '糖果仙境',
  'Cosmic Highway': '星际公路',
  'Night circuit': '霓虹夜赛',
  'Blossom pass': '樱花山道',
  'Brass works': '蒸汽工坊',
  'Dessert dream': '甜点梦境',
  'Star lane': '星海航道',
  'CARD SHIFT IN PROGRESS': '卡牌变形中',
  'Unfolding card geometry…': '正在展开卡牌结构…',
  'Fluffing up a pocket of cloud…': '正在聚起一团云朵…',
  'Folding the card into mist…': '正在将卡牌化作薄雾…',
  'Lowering the {name} machine…': '正在降落 {name} 赛车…',
  'Charging shadow energy…': '正在蓄积暗影能量…',
  'Slicing the card into shards…': '正在将卡牌切成碎片…',
  'Materialising the {name} machine…': '正在显现 {name} 赛车…',
  'Calling a rising tide…': '正在唤起上涨的潮汐…',
  'Dissolving the card into ripples…': '正在将卡牌化作涟漪…',
  'Lifting the {name} machine…': '正在升起 {name} 赛车…',
  'Summoning the blossom wind…': '正在召唤花瓣之风…',
  'Scattering the card into petals…': '正在将卡牌散作花瓣…',
  'Blossoming the {name} machine…': '正在绽放 {name} 赛车…',
  'Winding up the mainspring…': '正在上紧发条…',
  'Turning gears into place…': '正在转动齿轮就位…',
  'Assembling the {name} machine…': '正在组装 {name} 赛车…',
  'Finding the first crease…': '正在寻找第一道折痕…',
  'Unfolding the paper card…': '正在展开纸质卡牌…',
  'Folding the {name} machine…': '正在折叠 {name} 赛车…',
  'Systems online. Ready to race.': '系统就绪，准备开赛。',

  // Track start gate banners
  'N E O N   C I T Y': '霓虹之城',
  'S A K U R A   V A L L E Y': '樱花山谷',
  'C L O C K W O R K   F A C T O R Y': '钟表工厂',
  'C A N D Y   W O N D E R L A N D': '糖果仙境',
  'C O S M I C   H I G H W A Y': '星际公路',

  // Garage
  'PERSONAL GARAGE': '私人车库',
  'Previous car': '上一辆车',
  'Next car': '下一辆车',
  'Rotate left': '向左旋转',
  'Rotate right': '向右旋转',
  'Zoom out': '缩小',
  'Zoom in': '放大',
  'VIEWER': '视角',
  'Drag to rotate · Pinch to zoom': '拖动旋转 · 双指缩放',
  'Drag to rotate · Scroll to zoom · Q/E turn · Z/X zoom': '拖动旋转 · 滚轮缩放 · Q/E 转动 · Z/X 缩放',
  'Replay transformation': '重播变形',
  'Tap the arrows to browse your cars': '点按箭头浏览你的赛车',
  '←/→ browse · T replay · S select · Esc back': '←/→ 浏览 · T 重播 · S 选择 · Esc 返回',
  'Select for next race': '设为下场比赛座驾',
  'Selected for next race': '已设为下场比赛座驾',
  '{name} is set for your next race.': '{name} 已设为下场比赛座驾。',
  'Pick a car to set it for your next race.': '选择一辆车作为下场比赛座驾。',
  'Top Speed': '极速',
  'Acceleration': '加速',
  'Stability': '稳定',

  // Collection
  'PRIVATE GALLERY': '私人展厅',
  'The Collection': '卡牌收藏',
  '{count} cards owned': '已拥有 {count} 张卡牌',
  'Every card you own, framed and catalogued. Pick a piece to step closer.': '你拥有的每张卡牌都在此装裱收录。选择一件作品仔细欣赏。',
  'Filter collection': '筛选收藏',
  'Art series': '画风系列',
  'Filter by art series': '按画风系列筛选',
  'Supply': '发行量',
  'Filter by total supply': '按总发行量筛选',
  'Serial': '编号',
  'Filter by serial number': '按编号筛选',
  'Owned state': '持有状态',
  'Filter by owned state': '按持有状态筛选',
  'Reset filters': '重置筛选',
  'Showing 0 cards': '显示 0 张卡牌',
  'No cards in this wing': '此展区暂无卡牌',
  'No cards match the current filters.': '没有符合当前筛选条件的卡牌。',
  'Clear filters': '清除筛选',
  'Local collection · race rewards are preview editions until online issuance launches': '本地收藏 · 比赛奖励在线上发行上线前为预览版',
  'Tap a card to open it': '点按卡牌查看详情',
  'Click or press Enter on a card to open it': '点击或按回车打开卡牌',
  'All series': '全部系列',
  'All supplies': '全部发行量',
  'All serials': '全部编号',
  'All cards': '全部卡牌',
  'Owned': '已拥有',
  'Not owned': '未拥有',
  'No cards here yet.': '这里还没有卡牌。',
  'Every catalog card is already in your collection. New cards arrive as the collection grows.': '图鉴中的所有卡牌都已收入收藏。新卡牌会随收藏扩充而出现。',
  'No cards match these filters. Try widening your search.': '没有符合这些筛选条件的卡牌，试试放宽条件。',
  'Preview': '预览',
  'Full supply': '已满编',
  'Viewable': '可查看',
  'Catalog': '图鉴',
  'Preview edition': '预览版',
  'CARD DETAIL': '卡牌详情',
  'Flip card': '翻转卡牌',
  'Artwork description': '插画描述',
  'Car stats': '赛车属性',
  'Acquisition': '获取信息',
  'Source': '来源',
  'Edition': '版本',
  'Status': '状态',
  'Stock': '卡质',
  'Archive — full supply': '归档 — 已满编',
  'Owned — preview edition (this device)': '已拥有 — 预览版（本设备）',
  'Owned — local collection': '已拥有 — 本地收藏',
  'Full supply — viewable in archive': '已满编 — 归档可查看',
  'Not yet owned': '尚未拥有',
  'Preview edition — saved on this device until online issuance launches.': '预览版 — 保存在本设备，直至线上发行上线。',
  'Standard card stock': '标准卡纸',
  'Unlimited': '不限量',
  'Drag the card to tilt · tap it to flip': '拖动卡牌倾斜 · 点按翻转',
  'Move the pointer to tilt · click the card to flip': '移动指针倾斜 · 点击卡牌翻转',
  'Show back': '查看背面',
  'Show front': '查看正面',
  'Flip card to see its back': '翻转卡牌查看背面',
  'Flip card to see its front': '翻转卡牌查看正面',
  'Starter Edition': '初始版',
  'Preview Edition': '预览版',
  'Starter Collection': '初始卡组',
  'Race reward': '比赛奖励',
  'Not acquired yet': '尚未获得',
  'Win this card from a race reward to add it to your gallery.': '赢取比赛奖励即可将这张卡牌加入展厅。',
  'Every edition of this design has been issued. It stays in the gallery archive for viewing.': '该卡牌设计的所有版本均已发行，仍保留在展厅归档中供查看。',
  'Won as a race reward.': '作为比赛奖励获得。',
  'Won as a race reward on Neon City.': '在霓虹之城赢得的比赛奖励。',
  'Handed to every new racer at the gate — your first card and a permanent fixture of the starter set.': '每位新赛车手在起点领取的第一张卡牌，也是初始卡组中永久的成员。',
  'Part of the welcome trio every racer receives on arriving at the Neon City circuit.': '每位赛车手抵达霓虹之城赛道时获得的欢迎三卡之一。',
  'One of three starter cards gifted to new racers when they choose their first ride.': '新赛车手选择首辆座驾时获赠的三张初始卡牌之一。',

  // Race HUD, pause and controls
  'LAP': '圈数',
  'POS': '排名',
  'TIME': '用时',
  'km/h': '公里/时',
  'BOOST': '冲刺',
  'OFF TRACK · SLOWED': '偏离赛道 · 减速',
  'RACE PAUSED': '比赛暂停',
  'Paused': '已暂停',
  'Resume': '继续',
  'Restart race': '重新开始',
  'Change card': '更换卡牌',
  'RACE COMPLETE': '比赛结束',
  'Top three finishers': '前三名',
  'Race again': '再赛一场',
  'or arrows drive': '或方向键驾驶',
  'drift': '漂移',
  'boost': '冲刺',
  'pause': '暂停',
  'Steer left': '左转',
  'Steer right': '右转',
  'Drift': '漂移',
  'Brake': '刹车',
  'Accelerate': '加速',
  'GO!': '出发！',
  'FINISH!': '冲线！',

  // Results, rewards and progress
  'VICTORY ON {track}': '在{track}夺冠',
  '{name} crossed the line on the podium.': '{name} 冲上领奖台。',
  '{name} finished in the points and earned progress.': '{name} 进入积分区并获得进度。',
  '{name} brought it home and earned progress.': '{name} 顺利完赛并获得进度。',
  'Final position': '最终名次',
  'Total time': '总用时',
  'Best lap': '最快圈速',
  'Card': '卡牌',
  "Champion's vault": '冠军奖池',
  'Runner-up vault': '亚军奖池',
  'Podium vault': '领奖台奖池',
  'Choose one card from your {place} vault. It joins your collection with the next unused serial as a preview edition.': '从{place}奖池中选择一张卡牌。它会以预览版加入你的收藏，并获得下一个未使用编号。',
  'This reward vault is empty right now.': '该奖池目前为空。',
  'Every card in this vault is at full supply. All of them stay viewable in your collection.': '该奖池中的所有卡牌均已满编，但仍可在收藏中查看。',
  'Full': '已满',
  'Choose': '选择',
  'RACE PROGRESS': '比赛进度',
  'Finishing {place} grants reward progress. Finish on the podium to pick a card from the 1st, 2nd or 3rd place vault.': '第{n}名可获得奖励进度。登上领奖台即可从第1、第2或第3名奖池中挑选卡牌。',
  'Earned this race': '本场获得',
  'Total progress': '累计进度',
  'REWARD CLAIMED': '奖励已领取',
  'Added to your collection. Tracked on this device until online issuance launches.': '已加入你的收藏。在线上发行上线前保存在本设备。',
  '{place} Place Reward': '{place}奖励',
  'Chosen from {vault} after a race on {track}.': '在{track}的比赛后从{vault}中选取。',

  // Settings screen
  'OPTIONS': '选项',
  'Language': '语言',
  'Switch every menu, button and card into English or Simplified Chinese.': '将全部菜单、按钮与卡牌切换为英文或简体中文。',
  'Graphics quality': '画面质量',
  'Choose how much detail and resolution the game uses.': '选择游戏使用的细节与分辨率。',
  'Low': '低',
  'Medium': '中',
  'High': '高',
  'Low quality: lower resolution and fewer particles.': '低画质：降低分辨率并减少粒子。',
  'Medium quality: balanced resolution and effects.': '中画质：均衡分辨率与特效。',
  'High quality: full resolution and effects.': '高画质：完整分辨率与特效。',
  'Visual effects': '视觉特效',
  'Reduce motion': '减少动态效果',
  'Calms camera movement and screen animation.': '减弱镜头移动与画面动画。',
  'Particles and effects': '粒子与特效',
  'Shows racing trails, ambience and transformation bursts.': '显示赛车尾迹、环境氛围与变形粒子。',
  'Your progress and settings are saved on this device.': '你的进度与设置保存在本设备上。',

  // Templates and counts
  '{count} cards owned': '已拥有 {count} 张卡牌',
  'Showing {shown} of {total} cards': '显示 {shown} / {total} 张卡牌',
  'Edition of {supply}': '发行 {supply} 张',
  '{supply} editions': '发行 {supply} 张',
  '{supply} editions — full supply': '发行 {supply} 张 — 已满编',
  'SERIAL {serial}': '编号 {serial}',
  '{name} card details': '{name} 卡牌详情',
  '{name} artwork': '{name} 插画',
  'Car {n} of {total} owned': '已拥有车辆 {n} / {total}',
  'Car {wrapped} of {total} owned': '已拥有车辆 {wrapped} / {total}',
  '+{points} progress': '进度 +{points}',
  'Full supply · {count} editions issued': '已满编 · 已发行 {count} 张',
  'Next serial {serial}': '下一编号 {serial}',
  '{name}, full supply, no longer available': '{name}，已满编，暂不可选',
  '{name}, next serial {serial}, choose as reward': '{name}，下一编号 {serial}，选为奖励',
  'reward': '奖励',
  '1st Place': '第1名',
  '{name} card': '{name} 卡牌',

  // Game modes on Home and rules screens
  'Game modes': '游戏模式',
  'Time Trial': '计时赛',
  'Drift Challenge': '漂移挑战',
  'Championship': '锦标赛',
  'TIME TRIAL': '计时赛',
  'DRIFT CHALLENGE': '漂移挑战',
  'CHAMPIONSHIP': '锦标赛',
  'Tap Start to race · Pick a mode below · Collection · Garage · Settings': '点按开始比赛 · 在下方选择模式 · 收藏 · 车库 · 设置',
  'Enter Start · T Time Trial · D Drift · H Championship · C Collection · G Garage · S Settings': '回车开始 · T 计时赛 · D 漂移 · H 锦标赛 · C 收藏 · G 车库 · S 设置',
  'MODE RULES': '模式规则',
  'Back to home': '返回主页',
  'Rules': '规则',
  'Start Time Trial': '开始计时赛',
  'Start Drift Challenge': '开始漂移挑战',
  'Start Championship': '开始锦标赛',
  'Continue Championship': '继续锦标赛',
  'New Championship': '新的锦标赛',
  'Abandon': '放弃',
  'Home': '主页',
  'Try again': '再试一次',
  'Round {n}': '第 {n} 轮',
  'Round {n} of {total}': '第 {n} / {total} 轮',
  'IN PROGRESS': '进行中',
  'Card locked in': '卡牌已锁定',
  'Schedule': '赛程',
  'Championship points': '锦标赛积分',
  'Card locked in for all {rounds} rounds.': '卡牌将在全部 {rounds} 轮中锁定使用。',
  'Your card is locked in for all {rounds} rounds.': '你的卡牌将在全部 {rounds} 轮中锁定使用。',
  '{laps} laps': '{laps} 圈',
  'Solo run · {laps} laps': '单人模式 · {laps} 圈',
  'Race solo against the clock on any circuit. Your fastest lap for every track is saved as a personal best.': '在任意赛道单人对抗计时。你在每条赛道的最快圈速都会保存为个人最佳。',
  'Every completed lap is timed; your fastest lap on each track becomes your personal best.': '每完成一圈都会计时；你在每条赛道的最快圈速将成为个人最佳。',
  'Boost and drift are available. No rivals share the road.': '可使用冲刺与漂移，赛道上没有对手。',
  'Personal best laps': '个人最佳圈速',
  'No personal best yet': '暂无个人最佳',
  'Slide through corners for {seconds} seconds. Hold drift while steering to score points, chain drifts to raise your multiplier, and stay on the road to keep the combo alive.': '在 {seconds} 秒内滑过弯道。转向时按住漂移即可得分，连续漂移可提升倍率，留在赛道上才能保持连击。',
  'Time limit: {seconds} seconds': '时间限制：{seconds} 秒',
  'Hold drift while steering at speed to score. Chain drifts to raise your multiplier up to ×5.': '高速转向时按住漂移即可得分，连续漂移可将倍率提升至 ×5。',
  'Leaving the road ends the combo. Reach the target thresholds before time runs out.': '离开赛道会中断连击。在时间结束前达到目标分数。',
  'Target thresholds': '目标分数',
  'Track records': '赛道记录',
  'No drift record yet': '暂无漂移记录',
  'Best score: {score}': '最高分：{score}',
  'Bronze': '铜牌',
  'Silver': '银牌',
  'Gold': '金牌',
  'Three rounds, six rivals, one champion. Finish high in every race to score points and win the Championship Trophy Card.': '三轮比赛，六名对手，一位总冠军。每场比赛取得高名次即可赢得积分，并赢得锦标赛奖杯卡。',
  'Championship: pick the card you will race across all three rounds.': '锦标赛：选择你将用于全部三轮比赛的卡牌。',
  'Time Trial: pick your card, then choose a circuit to set a personal best.': '计时赛：选择卡牌，然后选择赛道创造个人最佳。',
  'Drift Challenge: pick your card, then choose a circuit to chase the targets.': '漂移挑战：选择卡牌，然后选择赛道冲击目标分数。',
  'Trophies earned: {count}': '已获奖杯卡：{count}',
  'Trophy card reward': '奖杯卡奖励',
  'Trophy card earned': '获得奖杯卡',
  'Championship Trophy Card': '锦标赛奖杯卡',
  'Hall of Champions': '冠军殿堂',
  'First overall across the Grand Prix series.': '大奖赛系列赛总冠军。',
  'Win the Championship to earn this trophy card.': '赢得锦标赛即可获得这张奖杯卡。',
  'The Championship Trophy Card is yours.': '锦标赛奖杯卡已归你所有。',
  'Champion': '冠军',
  'Locked': '未解锁',
  'Champion: {name}': '冠军：{name}',

  // Mode race HUD, results and records
  'SCORE': '得分',
  'COMBO': '连击',
  'BEST': '最佳',
  'ROUND': '轮次',
  'TIME UP!': '时间到！',
  'TIME TRIAL COMPLETE': '计时赛完成',
  'Best lap on {track}': '在{track}的最快圈速',
  'New personal best!': '新的个人最佳！',
  'Personal best': '个人最佳',
  'Lap times': '各圈用时',
  'Lap {n}': '第 {n} 圈',
  'Previous best: {time}': '此前最佳：{time}',
  'Record saved on this device.': '记录已保存在本设备。',
  'DRIFT CHALLENGE COMPLETE': '漂移挑战结束',
  'Final drift score on {track}': '{track} 最终漂移得分',
  'No target reached': '未达到目标',
  'Drift score': '漂移得分',
  'Best combo': '最高连击',
  'Previous best: {score}': '此前最佳：{score}',
  'Score saved on this device.': '分数已保存在本设备。',
  'Reached': '已达成',
  'Target': '目标',
  'ROUND {n} COMPLETE': '第 {n} 轮完成',
  'CHAMPIONSHIP COMPLETE': '锦标赛结束',
  'CHAMPION': '总冠军',
  'You won the Championship!': '你赢得了锦标赛！',
  '{name} is the champion.': '{name} 是总冠军。',
  '{name} finished {place} and scored +{points} points.': '{name} 以{place}完赛，获得 +{points} 积分。',
  'Championship position': '锦标赛排名',
  'Round points': '本轮积分',
  'Round position': '本轮名次',
  'Total points': '总积分',
  'Championship standings': '锦标赛排名',
  'Next race': '下一轮比赛',

  // Global limited-edition backend and offline preview marking
  'Limited Edition': '限量版',
  'Claiming…': '领取中…',
  'Choose one card from your {place} vault. Online it is issued a unique global serial; offline it is saved as a local preview edition.': '从{place}奖池中选择一张卡牌。在线时会分配唯一的全球编号；离线时保存为本地预览版。',
  'Verified limited edition — issued by the global supply registry.': '已验证限量版 — 由全球发行登记处签发。',
  'Saved on this device as a local preview edition while offline.': '离线时作为本地预览版保存在本设备。',
  'Global supply for this card is exhausted.': '该卡牌的全球发行量已用尽。',
  'Official limited editions synced · offline cards remain marked as preview editions': '官方限量版已同步 · 离线卡牌仍标记为预览版',
  'Syncing official limited editions…': '正在同步官方限量版…',
  'Offline · reward cards are saved as preview editions on this device': '离线 · 奖励卡牌将作为预览版保存在本设备',
  'Preview edition — a local offline card. It is not part of the global limited supply.': '预览版 — 本地离线卡牌，不属于全球限量发行。',
  'Verified limited edition — synced from the global registry.': '已验证限量版 — 已从全球登记处同步。',
  'Owned — verified limited edition': '已拥有 — 已验证限量版',

  // Card trading
  'Open trading': '打开交易',
  'Trade this card': '交易这张卡牌',
  'Offer a card': '挂出卡牌',
  'Steering wheel: drag right to steer right, left to steer left': '方向盘：右转向右，左转向左',
  'Throttle': '油门',
  'CARD EXCHANGE': '卡牌交换',
  'Trade': '交易',
  'Trade sections': '交易分区',
  'My duplicates': '我的重复卡',
  'Trade offers': '交易报价',
  'Trade code': '交易码',
  'Trade code ready': '交易码已生成',
  'OFFER CREATED': '报价已创建',
  'CODE PREVIEW': '交易码预览',
  'CONFIRM TRADE': '确认交易',
  'Confirm trade': '确认交易',
  'Confirm swap': '确认交换',
  'Swapping…': '交换中…',
  'Create Offer': '创建报价',
  'Refresh': '刷新',
  'Accept': '接受',
  'Done': '完成',
  'Cancel': '取消',
  'Sent offers': '我发出的报价',
  'Received offers': '我收到的报价',
  'No sent offers yet.': '还没有发出的报价。',
  'No received offers yet.': '还没有收到的报价。',
  'Loading trade offers…': '正在加载交易报价…',
  'Have a trade code?': '有交易码吗？',
  'Enter the 6-character code another player shared with you.': '输入其他玩家分享给你的 6 位交易码。',
  'Offer an official limited-edition card and share its trade code. Preview editions stay local and cannot be traded.': '用官方限量版卡牌创建报价并分享交易码。预览版只保存在本设备，无法交易。',
  'You are offline. Official card trading needs a connection.': '当前离线。交易官方卡牌需要网络连接。',
  'No official cards to trade yet': '还没有可交易的官方卡牌',
  'Win a podium reward online to receive an official limited-edition card.': '在线赢得领奖台奖励即可获得官方限量版卡牌。',
  'Share this code with another player.': '把交易码分享给其他玩家。',
  'Waiting for another player': '等待其他玩家',
  'Share this code with the player you want to trade with.': '把交易码分享给想与之交易的玩家。',
  'From {name}': '来自 {name}',
  'Trade with {name}': '与 {name} 交易',
  'This is your own trade code.': '这是你自己的交易码。',
  '{name} is offering this card. Choose one of your official cards to trade back.': '{name} 正在提供这张卡牌。选择一张你的官方卡牌进行交换。',
  'You receive': '你将获得',
  'You give': '你将给出',
  'Choose a card': '选择一张卡牌',
  'Choose one of your official cards': '选择一张你的官方卡牌',
  'Choose one of your official cards.': '请选择一张你的官方卡牌。',
  'You have no official cards to trade.': '你没有可交易的官方卡牌。',
  'Trade complete — {name} is now in your collection.': '交易完成 — {name} 已加入你的收藏。',
  'Only official limited-edition cards can be traded.': '只有官方限量版卡牌可以交易。',
  'Connect online to trade official cards.': '联网后才能交易官方卡牌。',
  'Enter a 6-character trade code.': '请输入 6 位交易码。',
  'No trade offer uses that code.': '没有使用该交易码的报价。',
  'This trade offer has already been completed.': '该交易报价已完成。',
  'This trade offer is no longer available.': '该交易报价已失效。',
  'You no longer own that card.': '你已不再拥有那张卡牌。',
  'Choose a different card to trade.': '请选择另一张卡牌进行交易。',
  'Trade failed. Try again.': '交易失败，请重试。',
  'Could not load trade offers.': '无法加载交易报价。',

  // Cloud save and recovery code
  'Cloud save & recovery': '云存档与恢复',
  'Your anonymous player identity is stored on this device. Keep this recovery code private and use it to bring your official cards, claims, trophies and records to another device.': '你的匿名玩家身份保存在本设备。请妥善保管此恢复码，用它可在另一台设备上找回官方卡牌、领取记录、奖杯和成绩。',
  'Online': '在线',
  'Offline': '离线',
  'Syncing…': '同步中…',
  'Last sync: {time}': '上次同步：{time}',
  'Never': '从未',
  'Recovery code': '恢复码',
  'Copy recovery code': '复制恢复码',
  'Copy': '复制',
  'Restoring switches this device to that player identity. Local preview editions stay here and remain clearly marked as Preview Editions.': '恢复后本设备将切换到该玩家身份。本地预览版会保留在本设备，并继续明确标记为预览版。',
  'Restore on another device': '在另一台设备上恢复',
  'Recovery code to restore': '要恢复的恢复码',
  'Restore': '恢复',
  'Restoring…': '恢复中…',
  'Recovery code copied.': '恢复码已复制。',
  'Could not copy automatically. Select the code and copy it.': '无法自动复制。请选择恢复码后手动复制。',
  'Enter a recovery code to restore.': '请输入要恢复的恢复码。',
  'Restoring your profile…': '正在恢复你的档案…',
  'That recovery code is not valid. Check it and try again.': '恢复码无效，请检查后重试。',
  'Profile restored. Official cards, claims, trophies and records are now synced to this device. Local preview editions stay marked on this device.': '档案已恢复。官方卡牌、领取记录、奖杯和成绩现已同步到此设备。本地预览版仍会保留并标记在本设备。',
  'Recovery code saved, but sync could not finish yet. It will complete when you reconnect.': '恢复码已保存，但同步尚未完成。重新联网后会继续同步。',

  // Gamepad / controller support
  'Controller connected': '手柄已连接',
  'No controller connected': '未连接手柄'
};

const PATTERNS = [
  [/^Showing (\d+) of (\d+) cards?$/, '显示 $1 / $2 张卡牌'],
  [/^Showing (\d+) cards?$/, '显示 $1 张卡牌'],
  [/^Edition of (\d+)$/, '发行 $1 张'],
  [/^(\d+) editions$/, '发行 $1 张'],
  [/^(\d+) editions — full supply$/, '发行 $1 张 — 已满编'],
  [/^Full supply · (\d+) editions issued$/, '已满编 · 已发行 $1 张'],
  [/^Next serial (.+)$/, '下一编号 $1'],
  [/^SERIAL (.+)$/, '编号 $1'],
  [/^Car (\d+) of (\d+) owned$/, '已拥有车辆 $1 / $2'],
  [/^\+(\d+) progress$/, '进度 +$1'],
  [/^(\d+)(?:st|nd|rd|th) Place Reward$/, '第$1名奖励']
];

export function getLang() {
  return currentLanguage;
}

export function setLang(lang) {
  currentLanguage = lang === 'zh' ? 'zh' : 'en';
  return currentLanguage;
}

export function setDocumentLanguage(lang) {
  currentLanguage = lang === 'zh' ? 'zh' : 'en';
  const root = document.documentElement;
  if (root) {
    root.lang = currentLanguage === 'zh' ? 'zh-CN' : 'en';
    root.dataset.lang = currentLanguage;
  }
  document.title = currentLanguage === 'zh' ? 'CardShift Racing · 卡牌竞速' : 'CardShift Racing';
}

/// Translate an English phrase, interpolating {placeholder} values.
export function t(text, vars) {
  if (typeof text !== 'string') return text;
  let out = currentLanguage === 'zh' && Object.prototype.hasOwnProperty.call(ZH, text) ? ZH[text] : text;
  if (vars) {
    for (const key of Object.keys(vars)) {
      out = out.split(`{${key}}`).join(String(vars[key]));
    }
  }
  return out;
}

/// Translate any already-assembled English phrase (used for DOM text/attrs).
export function translatePhrase(text) {
  if (currentLanguage !== 'zh' || typeof text !== 'string' || !text) return text;
  if (Object.prototype.hasOwnProperty.call(ZH, text)) return ZH[text];
  const chosen = /^Chosen from (.+) after a race on (.+)\.$/.exec(text);
  if (chosen) {
    const vault = ZH[chosen[1]] ?? chosen[1];
    const track = ZH[chosen[2]] ?? chosen[2];
    return `在${track}的比赛后从${vault}中选取。`;
  }
  for (const [pattern, replacement] of PATTERNS) {
    if (pattern.test(text)) return text.replace(pattern, replacement);
  }
  return text;
}

function ordinalEn(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

export function ordinalLabel(n) {
  return currentLanguage === 'zh' ? `第${n}名` : ordinalEn(n);
}

export function placeTitle(n, exclaim = false) {
  if (currentLanguage === 'zh') return `第${n}名${exclaim ? '！' : ''}`;
  return `${ordinalEn(n)} Place${exclaim ? '!' : ''}`;
}

export function placeRewardLabel(n) {
  return currentLanguage === 'zh' ? `第${n}名奖励` : `${ordinalEn(n).toUpperCase()} PLACE REWARD`;
}

// ------------------------------------------------------------ DOM translator

const ATTRS = ['aria-label', 'title', 'placeholder', 'alt'];
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'CODE', 'TEXTAREA']);

function translateTextNode(node) {
  if (currentLanguage !== 'zh') return;
  const raw = node.nodeValue;
  if (!raw) return;
  const trimmed = raw.trim();
  if (!trimmed) return;
  if (/^[\d\s:./%#+\-—–·,]+$/.test(trimmed)) return;
  const translated = translatePhrase(trimmed);
  if (translated !== trimmed) {
    const start = raw.indexOf(trimmed);
    if (start >= 0) {
      node.nodeValue = raw.slice(0, start) + translated + raw.slice(start + trimmed.length);
    }
  }
}

function translateAttr(el, name) {
  if (currentLanguage !== 'zh' || !el.getAttribute) return;
  const value = el.getAttribute(name);
  if (!value) return;
  const trimmed = value.trim();
  const translated = translatePhrase(trimmed);
  if (translated !== trimmed) el.setAttribute(name, translated);
}

function translateNode(node) {
  if (!node) return;
  if (node.nodeType === 3) {
    translateTextNode(node);
    return;
  }
  if (node.nodeType !== 1 && node.nodeType !== 11) return;
  if (node.nodeType === 1) {
    if (SKIP_TAGS.has(node.tagName)) return;
    for (const attr of ATTRS) translateAttr(node, attr);
  }
  for (const child of Array.from(node.childNodes)) translateNode(child);
}

function handleMutations(mutations) {
  if (currentLanguage !== 'zh') return;
  for (const mutation of mutations) {
    if (mutation.type === 'characterData') translateTextNode(mutation.target);
    else if (mutation.type === 'attributes') translateAttr(mutation.target, mutation.attributeName);
    else if (mutation.type === 'childList') {
      for (const added of mutation.addedNodes) translateNode(added);
    }
  }
}

/// Starts the HUD translation observer and translates any existing content.
export function installDomI18n(root) {
  if (!root) return;
  if (observer) observer.disconnect();
  observer = new MutationObserver(handleMutations);
  observer.observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS
  });
  if (currentLanguage === 'zh') translateNode(root);
}
