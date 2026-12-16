/* =========================================================
   出入境與轉機須知（2026-12-16 依官方網頁整理）：網頁「出入境」、LINE 提醒和問答共用
   - date：LINE 會在前一晚推播這一段；id 給問答庫（qa.js 的 key）使用
   - 公開網頁：不要寫姓名、票號、訂單編號
   ========================================================= */
// short：LINE 回報用的名稱；open：哪天起可以填；due：最晚哪天；on：LINE 固定在這幾天晚上提醒；track：要不要統計 6 人填完沒
const PERMITS = [
  { id: 'aueta', short: 'ETA', name: '澳洲 ETA（601）', who: '每人都要', when: '現在就能填，1/8 前完成', open: '2026-12-16', due: '2027-01-08', on: ['2026-12-16'], track: true, ready: '護照、信用卡，本人在場當場拍臉。要換發護照的人，先換好再辦。', body: '來回都會在墨爾本入境。用官方 Australian ETA app 申請，服務費 AUD 20；12 個月內可多次入境，所以 2/4 和 2/15 辦一次就好。', url: 'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/electronic-travel-authority-601' },
  { id: 'nzeta', short: 'NZeTA', name: '紐西蘭 NZeTA＋觀光稅 IVL', who: '每人都要', when: '現在就能填，1/8 前完成', open: '2026-12-16', due: '2027-01-08', on: ['2026-12-16'], track: true, ready: '護照、信用卡、可以拍照的手機。app 一次可辦 10 人。', body: '用官方 NZeTA app 最便宜：NZD 17，另加 IVL NZD 100。官方說要預留 72 小時審核，效期 2 年。', url: 'https://www.immigration.govt.nz/visas/new-zealand-electronic-travel-authority-nzeta/' },
  { id: 'nztd', short: 'NZTD', name: '紐西蘭入境申報 NZTD', who: '每人都要', when: '2/4 18:20 起才能送出', open: '2027-02-04', due: '2027-02-05', on: ['2027-02-03', '2027-02-04', '2027-02-05'], track: true, ready: '護照、基督城第一晚的地址、過去 30 天去過的國家、航班 NZ218、要帶進紐西蘭的食物和藥品。', body: '免費。我們在墨爾本過夜，所以最早是墨爾本起飛前 24 小時才能送出（墨爾本時間），過紐西蘭海關前要完成。', url: 'https://www.travellerdeclaration.govt.nz/' },
  { id: 'ipc', short: 'IPC', name: '澳洲入境旅客卡 IPC', who: '每人、每次入境', when: '2/4、2/15 各一張紙本', open: '2027-02-04', due: '2027-02-15', on: ['2027-02-03', '2027-02-14'], track: false, ready: '原子筆、護照、航班號碼、在澳洲的住址。', body: '機上或機場領紙本，要用英文填。官網有繁體中文範本可以先看。', url: 'https://www.abf.gov.au/entering-and-leaving-australia/crossing-the-border/at-the-border/incoming-passenger-card-%28ipc%29' },
  { id: 'sgac', short: 'SGAC', name: '新加坡入境卡 SGAC', who: '留在轉機區就不用', when: '要出機場才填', open: '', due: '', on: [], track: false, ready: '', body: '免費，抵達前 3 天內（含當天）線上填。台灣護照效期 6 個月以上可免簽停留 30 天。', url: 'https://www.ica.gov.sg/information-and-e-services/entry-and-departure/entering-singapore/sg-arrival-card-with-electronic-health-declaration' },
];
const BORDER = [
  { id: 'tw-out', date: '2027-02-03', flag: '🇹🇼', place: '桃園 T1', title: '桃園出境', when: '2/3 20:20 前到機場，23:20 起飛（TR893）',
    need: '櫃檯可能會查澳洲 ETA，先存好核准通知。',
    points: ['行李直掛墨爾本：看行李條上的目的地是不是 MEL。酷航托運 20 kg、手提合計 10 kg。', '行動電源和鋰電池只能放手提。', '不要帶水果、肉類、肉乾、蜂蜜；澳洲和紐西蘭都查得很嚴。', '不要帶電子煙，新加坡禁止。'],
    links: [['澳洲 ETA 官網', 'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/electronic-travel-authority-601']] },
  { id: 'sg-go', date: '2027-02-04', flag: '🇸🇬', place: '新加坡 T1', title: '去程新加坡轉機', when: '2/4 04:00 到，10:55 飛（T1 轉 T1，約 6 小時 55 分）',
    need: '留在轉機區：不用簽證，也不用填新加坡入境卡。',
    points: ['行李直掛，不用領。留在轉機區，到轉機櫃檯或登機門確認下一段登機證。', '想出機場：要先填 SGAC、過海關，護照效期要 6 個月以上。04:00 店家多半沒開，而且 09:00 左右就要回來，不建議。', '免費新加坡觀光團最早 10:00 開始，這次趕不上。', '電子煙在新加坡違法，轉機也不要帶。'],
    links: [['新加坡轉機規定（ICA）', 'https://www.ica.gov.sg/information-and-e-services/entry-and-departure/entering-singapore/transit-through-singapore'], ['新加坡入境卡 SGAC', 'https://www.ica.gov.sg/information-and-e-services/entry-and-departure/entering-singapore/sg-arrival-card-with-electronic-health-declaration'], ['電子煙取締公告（HSA）', 'https://www.hsa.gov.sg/announcements/continued-efforts-to-crackdown-on-e-vaporiser-offences/']] },
  { id: 'mel-in', date: '2027-02-04', flag: '🇦🇺', place: '墨爾本 T2', title: '去程入境墨爾本', when: '2/4 21:20 到（TR038），入境住一晚',
    need: '要有澳洲 ETA，並填紙本入境旅客卡 IPC。',
    points: ['順序：護照查驗 → 領行李 → 交 IPC、檢疫 → 出關。16 歲以上持晶片護照可走 SmartGate。', '所有食物、藥品、木製品、動植物製品都要在 IPC 勾「Yes」。帶了就申報，漏報會罰錢，嚴重會取消簽證。', '藥品留原包裝，處方藥附英文處方。', '現金合計等值 AUD 10,000 以上要申報。', '成人免稅額：一般物品 AUD 900、酒 2.25 公升。', '出關後搭 SkyBus 或叫車到市區，先通知住宿會 00:00 左右到。'],
    links: [['IPC 說明與中文範本', 'https://www.abf.gov.au/entering-and-leaving-australia/crossing-the-border/at-the-border/incoming-passenger-card-%28ipc%29'], ['哪些食物要申報', 'https://www.abf.gov.au/entering-and-leaving-australia/can-you-bring-it-in/categories/food'], ['免稅額', 'https://www.abf.gov.au/entering-and-leaving-australia/duty-free'], ['現金申報', 'https://www.austrac.gov.au/business/how-comply-guidance-and-resources/reporting/money-brought-or-out-australia-cbm']] },
  { id: 'mel-go', date: '2027-02-05', flag: '🇦🇺', place: '墨爾本', title: '去程墨爾本一日遊與出境', when: '2/5 白天市區，15:40 前到 T2，18:20 起飛（NZ218）',
    need: '已經入境，不用再辦簽證。報到時櫃檯會看 NZeTA。',
    points: ['早上先退房，行李放 Southern Cross 車站置物櫃，或問住宿能不能寄放。', '維多利亞女王市場週五營業到 15:00，離住宿走路約 15 分鐘。', '順路的店：Bakemono（可頌，07:30–15:00）、Little Rogue（咖啡，07:30–17:00）、Time after time（可頌早午餐，07:00–15:30）、Degraves 咖啡街。', '最晚 15:10 搭上 SkyBus，從 Southern Cross 車站出發，約 30 分鐘；6 個人也可比較叫大車的價錢。', '這段和前面分開出票，要重新報到和托運：1 件 23 kg，手提 7 kg。', '上機前吃完或丟掉水果和生鮮。', '同一家店買滿 AUD 300、60 天內出境，可在機場辦退稅（TRS）。'],
    links: [['SkyBus 市區線', 'https://www.skybus.com.au/melbourne-city-express'], ['市場營業時間', 'https://qvm.com.au/blog/faq/when-is-the-market-open/'], ['退稅 TRS', 'https://www.abf.gov.au/entering-and-leaving-australia/tourist-refund-scheme'], ['墨爾本機場', 'https://www.melbourneairport.com.au/terminal-2-guide'], ['📍 Bakemono Bakers', 'https://www.google.com/maps/search/?api=1&query=Bakemono%20Bakers%2C%20273%20Little%20Lonsdale%20St%2C%20Melbourne%20VIC%203000'], ['📍 Little Rogue', 'https://www.google.com/maps/search/?api=1&query=Little%20Rogue%2C%2012%20Drewery%20Ln%2C%20Melbourne%20VIC%203000'], ['📍 Time after time', 'https://www.google.com/maps/search/?api=1&query=Time%20after%20time%2C%207%20Howey%20Pl%2C%20Melbourne%20VIC%203000'], ['📍 Degraves 咖啡街', 'https://www.google.com/maps/search/?api=1&query=Degraves%20St%2C%20Melbourne%20VIC%203000']] },
  { id: 'chc-in', date: '2027-02-05', flag: '🇳🇿', place: '基督城機場', title: '入境基督城', when: '2/5 23:45 到（NZ218）',
    need: '要有 NZeTA，並在過海關前送出 NZTD。護照效期要到離境後至少 3 個月。',
    points: ['NZTD 2/4 18:20（墨爾本時間）起可以送出：在墨爾本住宿用 Wi-Fi 填好，用英文作答。', '食物、藥品、用過的登山鞋、露營和戶外用品都要申報，鞋底泥土先刷乾淨。', '漏報或申報不實，當場至少罰 NZD 400。不確定就申報，或丟進入關前的丟棄桶。', '不要帶：水果、肉類、蜂蜜、種子。', '菸 50 支或菸草 50 g、酒類超過免稅量要申報；現金等值 NZD 10,000 以上也要。', '台灣晶片護照、10 歲以上可走 eGate。準備好回程機票和住宿資料以備查問。'],
    links: [['填 NZTD', 'https://www.travellerdeclaration.govt.nz/'], ['NZeTA', 'https://www.immigration.govt.nz/visas/new-zealand-electronic-travel-authority-nzeta/'], ['海關要申報的物品', 'https://www.customs.govt.nz/travel-to-and-from-new-zealand/travel-by-air/on-your-arrival'], ['檢疫規定（MPI）', 'https://www.mpi.govt.nz/travel-and-recreation/arriving-in-new-zealand/'], ['eGate', 'https://www.customs.govt.nz/travel-to-and-from-new-zealand/travel-by-air/egate']] },
  { id: 'chc-out', date: '2027-02-15', flag: '🇳🇿', place: '基督城機場', title: '基督城出境', when: '2/15 03:30 前到機場，06:05 起飛（QF168）',
    need: '離開紐西蘭不用再填 NZTD。櫃檯會查澳洲 ETA。',
    points: ['凌晨沒有住宿接駁，03:00 的計程車前一天先約好。', '托運 30 kg，手提合計 7 kg。液體、果醬類紀念品放托運。', '和下一段新航分開出票：報到時問能不能直掛台北。信裡只確認新航兩段之間直掛，先當作要在墨爾本領行李。', 'eGate 正在汰換到 2027/9，海關建議多留時間。', '隨身現金等值 NZD 10,000 以上要申報。', '下一站是澳洲：吃剩的水果、肉類、蜂蜜不要帶上飛機。'],
    links: [['eGate 與出境提醒', 'https://www.customs.govt.nz/travel-to-and-from-new-zealand/travel-by-air/egate'], ['基督城機場', 'https://www.christchurchairport.co.nz/']] },
  { id: 'mel-back', date: '2027-02-15', flag: '🇦🇺', place: '墨爾本', title: '回程墨爾本入境、一日遊與出境', when: '2/15 08:00 到 T2，17:00 前回 T2，19:25 起飛（SQ208）',
    need: '要再次入境：用同一個澳洲 ETA，每人再填一張 IPC。澳航若請你在 app 填電子申報，照做就不用紙本。',
    points: ['紐西蘭買的蜂蜜、肉乾、羊毛皮製品、木製品都要申報。走過農場或步道的鞋子也要申報，先刷乾淨。', '在墨爾本轉機 11 小時 25 分。領行李後可寄放機場寄物處（T2、T3 之間一樓，06:00–24:00，付費）。', '週一維多利亞女王市場休息，改逛皇家植物園、戰爭紀念館、NGV 美術館和百貨。', '順路的店：Mile End（貝果，08:00–15:00）、Good Measure（咖啡，08:00–23:00）、Overlay（咖啡，07:30–16:00）。前兩家在免費電車區外，搭車要刷卡。', '最晚 16:25 在 Southern Cross 車站搭上 SkyBus；要退稅就 15:45 前走。', '新航托運 25 kg、手提 7 kg；行李直掛桃園，確認行李條是 TPE。', '要辦退稅就提早到，商品和發票帶在手上。'],
    links: [['澳洲 ETA', 'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/electronic-travel-authority-601'], ['IPC 說明與中文範本', 'https://www.abf.gov.au/entering-and-leaving-australia/crossing-the-border/at-the-border/incoming-passenger-card-%28ipc%29'], ['哪些食物要申報', 'https://www.abf.gov.au/entering-and-leaving-australia/can-you-bring-it-in/categories/food'], ['T2 設施與寄物', 'https://www.melbourneairport.com.au/terminal-2-guide'], ['NGV 開放時間', 'https://www.ngv.vic.gov.au/plan-your-visit/'], ['退稅 TRS', 'https://www.abf.gov.au/entering-and-leaving-australia/tourist-refund-scheme'], ['📍 Mile End Bagels', 'https://www.google.com/maps/search/?api=1&query=Mile%20End%20Bagels%2C%2014%20Johnston%20St%2C%20Fitzroy%20VIC%203065'], ['📍 Good Measure', 'https://www.google.com/maps/search/?api=1&query=Good%20Measure%2C%20193%20Lygon%20St%2C%20Carlton%20VIC%203053'], ['📍 Overlay Coffee', 'https://www.google.com/maps/search/?api=1&query=Overlay%20Coffee%2C%20320%20Little%20Lonsdale%20St%2C%20Melbourne%20VIC%203000']] },
  { id: 'sg-back', date: '2027-02-16', flag: '🇸🇬', place: '新加坡', title: '回程新加坡轉機', when: '2/16 00:15 到，11:40 從 T3 飛（SQ878，約 11 小時 25 分）',
    need: '過夜住宿待訂。住轉機區內的旅館：不用簽證，也不用填新加坡入境卡。',
    points: ['行李直掛桃園，不用領。', '訂房選 2/15 入住、2/16 退房。轉機區內有過境旅館；住 Jewel、T3 旁或市區都要入境。', '想入境：抵達前 3 天內（含當天）填 SGAC，護照效期 6 個月以上。', '入境新加坡沒有免稅菸，口香糖、電子煙不能帶。', '免費新加坡觀光團 10:00 才開始，這次也趕不上。'],
    links: [['新加坡轉機規定（ICA）', 'https://www.ica.gov.sg/information-and-e-services/entry-and-departure/entering-singapore/transit-through-singapore'], ['新加坡入境卡 SGAC', 'https://www.ica.gov.sg/information-and-e-services/entry-and-departure/entering-singapore/sg-arrival-card-with-electronic-health-declaration'], ['新加坡海關', 'https://www.customs.gov.sg/at-customs/arriving-in-singapore/']] },
  { id: 'tw-in', date: '2027-02-16', flag: '🇹🇼', place: '桃園 T2', title: '回到台灣', when: '2/16 16:20 到（SQ878）',
    need: '本國護照直接入境。',
    points: ['肉乾、香腸、含肉的泡麵都不能帶；未經檢疫帶入肉品可罰 1 萬到 100 萬元。', '新鮮水果、種子、植物也不能帶，機上沒吃完就留在飛機上。', '超過免稅額、或不確定能不能帶，走紅線申報。'],
    links: [['肉品規定（關務署）', 'https://web.customs.gov.tw/singlehtml/2222?cntId=229f4eb537594bd6876b01031aa0129d'], ['哪些情形要申報（關務署）', 'https://web.customs.gov.tw/kaohsiung/singlehtml/ed23ba99ec2c4d8f9634ceda2064de1c?cntId=be26a7df2ed4488584aa7ccea51d39b5']] },
];
