/**
 * 介面文字（繁體中文、台灣用語）。畫面上的字一律從這裡取用（CLAUDE.md 工作規則 5）。
 * 例外：會議代碼、參與者名字等「資料」，以及規格指定的「Beta」標籤。
 */
export const strings = {
  app: {
    name: "譯起開會",
    description:
      "多語言視訊會議：每個人選擇偏好的語言，別人說的話就用 AI 譯音念給你聽，並顯示同步字幕。",
    meetingTitle: (code: string) => `${code} - 譯起開會`,
    home: "譯起開會首頁",
  },

  home: {
    title: "用自己的語言，自在開會",
    subtitle:
      "每個人選擇偏好的語言，別人說的話會即時翻成你的語言，保留講者的語氣，還有同步字幕",
    newMeeting: "發起會議",
    codeInput: "輸入會議代碼或連結",
    join: "加入",
    invalidCode: "找不到這個會議，請確認代碼格式，例如 abc-defg-hij",
    featureTitle: "語言不同，也能暢談",
    featureBody:
      "進入會議後選擇你偏好的語言，就能聽到保留講者語氣的 AI 譯音，並看到同步字幕",
  },

  preJoin: {
    title: "準備好加入了嗎？",
    nameLabel: "你的名字",
    joinNow: "立即加入",
    cameraOff: "鏡頭已關閉",
    turnOnMic: "開啟麥克風",
    turnOffMic: "關閉麥克風",
    turnOnCamera: "開啟鏡頭",
    turnOffCamera: "關閉鏡頭",
    microphone: "麥克風",
    speaker: "喇叭",
    camera: "鏡頭",
    deviceLabel: (kind: string, device: string) => `${kind}：${device}`,
  },

  room: {
    micMuted: "麥克風已關閉",
    translatedFrom: (language: string) => `翻譯自${language}`,
    translating: "翻譯中",
    turnOnMic: "開啟麥克風",
    turnOffMic: "關閉麥克風",
    turnOnCamera: "開啟鏡頭",
    turnOffCamera: "關閉鏡頭",
    translation: "語音翻譯",
    leave: "退出通話",
    details: "會議詳細資料",
  },

  readyCard: {
    title: "你的會議已準備就緒",
    body: "將這個會議連結分享給想邀請的對象，對方就能直接加入。",
    close: "關閉",
    copyLink: "複製會議連結",
    copied: "已複製",
  },

  details: {
    title: "會議詳細資料",
    joiningInfo: "加入資訊",
    copy: "複製加入資訊",
    copied: "已複製",
    close: "關閉",
  },

  translation: {
    title: "語音翻譯",
    beta: "Beta",
    close: "關閉",
    heading: "用你偏好的語言收聽",
    preferredLanguage: "你偏好的語言",
    headphonesHint: "建議戴上耳機，避免喇叭播出的聲音被麥克風收進去。",
    delayNote: "翻譯會導致對話延遲",
  },

  captions: {
    region: "翻譯字幕",
    speakerWithSource: (name: string, language: string) =>
      `${name}（原文語言：${language}）`,
  },

  left: {
    title: "你已離開會議",
    rejoin: "重新加入",
    returnHome: "返回主畫面",
  },

  invalidMeeting: {
    title: "請檢查會議代碼",
    body: "網址中的會議代碼不正確，請確認後再試一次，例如 abc-defg-hij。",
    returnHome: "返回主畫面",
  },

  /** 「你偏好的語言」選單的顯示名稱；key 是 lang 屬性值（CLAUDE.md「支援語言」）。 */
  languages: {
    none: "原文",
    "zh-Hant": "繁體中文",
    "zh-Hans": "簡體中文",
    en: "英文",
    ja: "日文",
    ko: "韓文",
    es: "西班牙文",
    fr: "法文",
    de: "德文",
    it: "義大利文",
    "pt-BR": "葡萄牙文（巴西）",
    vi: "越南文",
    th: "泰文",
    id: "印尼文",
  },

  /** 字幕「原文語言」與「翻譯自Z」的顯示名稱；key 是語言代碼的第一段（zh-* → 中文）。 */
  sourceLanguages: {
    zh: "中文",
    en: "英文",
    ja: "日文",
    ko: "韓文",
    es: "西班牙文",
    fr: "法文",
    de: "德文",
    it: "義大利文",
    pt: "葡萄牙文",
    vi: "越南文",
    th: "泰文",
    id: "印尼文",
  },
} as const;
