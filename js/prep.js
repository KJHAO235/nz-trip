/* =========================================================
   行前準備時程與行李清單（2026-12-15 整理）
   - 這份資料同時供網頁和 LINE 提醒使用：改完要跑 python3 build.py 和 node tools/build_line.mjs
   - date：建議完成日，LINE 會在這天提醒；id 不要改，勾選紀錄靠它
   - 公開網頁：不要寫姓名、護照號碼、訂單編號
   ========================================================= */
const PREP = [
  { id: 'passport', date: '2026-12-20', cat: '證件', title: '檢查 6 本護照效期', body: '紐西蘭要求離境後至少還有 3 個月效期；還要在新加坡轉機，建議回國日起算有 6 個月以上（2027/8/16 之後到期）。不夠就馬上換發。' },
  { id: 'ticket6', date: '2026-12-20', cat: '機票', title: '確認第 6 位的機票', body: '信箱裡只找到 5 人的機票，請確認第 6 位已開票，以及回程日期。' },
  { id: 'idp', date: '2026-12-31', cat: '證件', title: '三位駕駛辦國際駕照', body: '到監理所辦理。取車和開車都要帶台灣駕照正本，加上國際駕照或 NZTA 認可的英文譯本。GO Rentals 的信寫的是認可譯本，先問清楚國際駕照是否可以。' },
  { id: 'chc', date: '2027-01-04', cat: '住宿', title: '決定 2/5 基督城住哪間', body: '4 筆留 1 筆。先問房東凌晨 01:15 左右能否入住；Avonhead 的免費取消到 1/7。' },
  { id: 'qt', date: '2027-01-06', cat: '住宿', title: '決定 2/9–2/11 皇后鎮住哪間', body: '3 筆留 1 筆。Spinnaker Bay 的免費取消到 1/9。' },
  { id: 'sin', date: '2027-01-06', cat: '住宿', title: '訂新加坡過夜住宿（待訂）', body: '2/16 00:15 到、11:40 飛，訂 2/15 入住、2/16 退房，6 人。轉機區內的過境旅館不用入境；住 Jewel、T3 旁或市區要入境，並填 SGAC。', url: 'https://www.changiairport.com/en/at-changi/facilities-and-services-directory/transit-hotels.html' },
  { id: 'nzeta', date: '2027-01-08', cat: '簽證', title: '申請紐西蘭 NZeTA（每人）', body: '用官方 NZeTA app 申請最便宜，一次可辦 10 人。官方說審核最多 72 小時，別拖到最後一週。費用：NZeTA NZD 17 起，另加觀光稅 IVL（NZD 100），以付款頁為準。效期 2 年。', url: 'https://www.immigration.govt.nz/visas/new-zealand-electronic-travel-authority-nzeta/' },
  { id: 'aueta', date: '2027-01-08', cat: '簽證', title: '申請澳洲 ETA（每人）', body: '2/4 和 2/15 都會在墨爾本入境，所以澳洲也要辦；12 個月內可多次入境，辦一次就好。用官方 Australian ETA app 申請，服務費 AUD 20。', url: 'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/electronic-travel-authority-601' },
  { id: 'tours', date: '2027-01-10', cat: '活動', title: '預約觀星團、冰河船、天空纜車', body: '2/10 Skyline、2/11 觀星團、2/12 Glacier Explorers 目前都沒找到訂單。2 月是旺季，觀星團和冰河船先訂。' },
  { id: 'insure', date: '2027-01-15', cat: '保險', title: '投保旅平險與不便險', body: '確認包含海外醫療、班機延誤、行李遺失，並涵蓋 2/3–2/16。機票分開出票，延誤影響下一段時能不能理賠要特別問。' },
  { id: 'esim', date: '2027-01-20', cat: '網路', title: '買 eSIM 或網卡', body: '要涵蓋澳洲 2/4–2/5、2/15 和紐西蘭 2/5–2/15。Milford Road 大多沒有訊號。' },
  { id: 'gear', date: '2027-01-20', cat: '行李', title: '採買行李用品', body: '防蚊液（防 sandfly）、雨衣、防風外套、防曬、I 型轉接頭、暈船藥、紅光手電筒。' },
  { id: 'tekapo', date: '2027-01-25', cat: '住宿', title: '確認 Tekapo 住宿付款狀態', body: 'Retro Inn 的付款狀態沒有確認到；免費取消到 1/27，趁之前在 Booking.com 看清楚。' },
  { id: 'arrive', date: '2027-01-28', cat: '住宿', title: '通知各住宿抵達時間', body: '特別是墨爾本和基督城的深夜抵達。Te Anau 順便問 2/9 清晨 06:40 怎麼還鑰匙。' },
  { id: 'pack1', date: '2027-01-30', cat: '行李', title: '開始打包並秤重', body: '以最嚴的一段為準：去程托運 20 kg、酷航手提共 10 kg、其他航空手提 7 kg。回程額度是 25–30 kg，留空間給紀念品。' },
  { id: 'docs', date: '2027-02-01', cat: '文件', title: '下載離線地圖、存好訂單', body: 'Google 地圖離線下載整個南島；機票、住宿、租車和活動的確認信存到手機，再印一份。' },
  { id: 'checkin', date: '2027-02-02', cat: '機票', title: '線上報到、最後檢查行李', body: '酷航 TR893 2/3 23:20 起飛，3 小時前到桃園 T1。GO Rentals 的線上報到也先完成。行動電源和鋰電池放手提。' },
  { id: 'depart', date: '2027-02-03', cat: '機票', title: '今晚出發：TR893 23:20', body: '20:20 前到桃園 T1。確認護照、NZeTA、澳洲 ETA、駕照正本、國際駕照、信用卡。' },
  { id: 'nztd', date: '2027-02-05', cat: '簽證', title: '填紐西蘭入境申報 NZTD（每人）', body: '免費，用英文填。2/4 18:20（墨爾本時間）起才能送出，2/4 晚上在墨爾本住宿就可以填，到基督城過海關前要完成。', url: 'https://www.travellerdeclaration.govt.nz/' },
  { id: 'aucard', date: '2027-02-14', cat: '簽證', title: '清掉吃剩的水果、肉類和蜂蜜', body: '2/15 會再入境澳洲。帶著的食物和紀念品都要在入境旅客卡申報，鞋底泥土也先刷乾淨。', url: 'https://www.abf.gov.au/entering-and-leaving-australia/can-you-bring-it-in/categories/food' },
];

const PACKING = [
  { cat: '證件與錢', items: ['護照', 'NZeTA、澳洲 ETA 核准通知（存手機）', '台灣駕照正本＋國際駕照', '信用卡 2 張（主租人要帶本人的卡）', '少量紐幣、澳幣', '保險單、訂單影本'] },
  { cat: '衣物（洋蔥式）', items: ['防風防水外套', '刷毛或輕羽絨（觀星、看企鵝、甲板）', '短袖、薄長袖各 3–4 件', '長褲 2–3 件', '內衣褲、襪子 5–6 天份（途中洗衣）', '毛帽、薄手套', '泳衣（想泡池或玩水再帶）'] },
  { cat: '鞋子', items: ['好走的防滑鞋（先刷乾淨泥土）', '拖鞋'] },
  { cat: '防曬與藥品', items: ['高係數防曬乳、太陽眼鏡、帽子', '防蚊液、止癢藥（sandfly）', '暈船暈車藥', '個人藥品（附英文處方）、感冒腸胃藥'] },
  { cat: '電子用品', items: ['I 型轉接頭、延長線', '行動電源（放手提）', '車用手機架、充電線', '相機、望遠鏡、紅光手電筒'] },
  { cat: '車上與雜項', items: ['折疊保冷袋、水壺', '購物袋、夾鏈袋', '洗衣袋、小包洗衣精', '盥洗用品、毛巾（Te Anau 宿舍毛巾要租）'] },
  { cat: '不要帶', items: ['水果、肉類、蜂蜜、種子', '沾泥土的鞋子或帳篷'] },
];
