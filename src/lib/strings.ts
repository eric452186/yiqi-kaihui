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
    joining: "正在加入…",
    cameraOff: "鏡頭已關閉",
    cameraStarting: "鏡頭啟動中…",
    cameraUnavailable: "無法使用鏡頭",
    turnOnMic: "開啟麥克風",
    turnOffMic: "關閉麥克風",
    turnOnCamera: "開啟鏡頭",
    turnOffCamera: "關閉鏡頭",
    microphone: "麥克風",
    speaker: "喇叭",
    camera: "鏡頭",
    deviceLabel: (kind: string, device: string) => `${kind}：${device}`,
    /** 裝置選單：還沒取得權限時瀏覽器不給裝置名稱。 */
    permissionNeeded: "需要權限",
    noDevice: "找不到裝置",
    systemDefault: "系統預設",
  },

  /** 會前預覽：鏡頭／麥克風無法使用時的說明（CLAUDE.md 階段 2：拒絕權限時顯示中文說明與重試方法）。 */
  mediaProblem: {
    devices: { video: "鏡頭", audio: "麥克風", both: "鏡頭和麥克風" },
    denied: {
      title: (devices: string) => `無法使用${devices}`,
      body: (devices: string) => `瀏覽器沒有允許這個網站使用${devices}。可以這樣重試：`,
      steps: (siteSettings: string) => [
        `按一下網址列左邊的網站設定圖示，把${siteSettings}改成「允許」，再重新整理頁面。`,
        "如果剛才只是關掉了瀏覽器的詢問視窗，按一下預覽畫面上的按鈕，瀏覽器會再問一次。",
        "還是不行的話，請到電腦的隱私權設定允許瀏覽器使用（Mac：系統設定 → 隱私權與安全性 → 相機／麥克風）。",
      ],
      /** Chrome 網站設定裡的名稱。 */
      siteSettings: { video: "「攝影機」", audio: "「麥克風」", both: "「攝影機」和「麥克風」" },
    },
    notFound: {
      title: (devices: string) => `找不到${devices}`,
      body: (devices: string) =>
        `請確認${devices}已經接上電腦，再按一下預覽畫面上的按鈕重試；有多個裝置時，也可以從下方選單換一個。`,
    },
    inUse: {
      title: (devices: string) => `${devices}正在被其他程式使用`,
      body: () =>
        "請關閉其他正在使用的程式或分頁（例如其他視訊會議），再按一下預覽畫面上的按鈕重試；也可以從下方選單換一個裝置。",
    },
    other: {
      title: (devices: string) => `無法啟動${devices}`,
      body: () => "請重新整理頁面再試一次；有多個裝置時，也可以從下方選單換一個。",
    },
  },

  /** 「立即加入」／「重新加入」失敗時的提示。 */
  joinError: {
    roomFull: (max: number) => `這場會議已滿（最多 ${max} 人），暫時無法加入。`,
    network: "無法連線到會議，請檢查網路後再試一次。",
    unavailable: "目前無法加入會議，請稍後再試一次。",
  },

  room: {
    micMuted: "麥克風已關閉",
    translatedFrom: (language: string) => `翻譯自${language}`,
    translating: "翻譯中",
    /** 備援：翻譯 Agent 不在，或講者麥克風開著 5 秒還沒有譯音 → 改播原聲。 */
    translationUnavailable: "無法翻譯",
    turnOnMic: "開啟麥克風",
    turnOffMic: "關閉麥克風",
    turnOnCamera: "開啟鏡頭",
    turnOffCamera: "關閉鏡頭",
    translation: "語音翻譯",
    leave: "退出通話",
    details: "會議詳細資料",
  },

  /** 會議室的提示（深色小方塊，底部列上方）。 */
  notice: {
    reconnecting: "連線中斷，正在重新連線…",
    reconnected: "已重新連線",
    audioBlocked: "瀏覽器暫停了會議的聲音",
    playAudio: "播放聲音",
    micFailed: "無法開啟麥克風，請確認麥克風已接上，且沒有被其他程式使用",
    cameraFailed: "無法開啟鏡頭，請確認鏡頭已接上，且沒有被其他程式使用",
    micDenied: "瀏覽器沒有允許使用麥克風，請到網址列左邊的網站設定改成「允許」",
    cameraDenied: "瀏覽器沒有允許使用鏡頭，請到網址列左邊的網站設定改成「允許」",
    /** 會議中麥克風／鏡頭被拔掉（階段 5）：改用別的裝置、找不到裝置、接回來後重新開啟。 */
    mic: {
      switched: (device: string) =>
        device ? `麥克風已中斷連線，改用「${device}」` : "麥克風已中斷連線，已改用其他麥克風",
      missing: "找不到麥克風，接上後會自動開啟",
      restored: (device: string) =>
        device ? `麥克風已重新開啟（${device}）` : "麥克風已重新開啟",
    },
    camera: {
      switched: (device: string) =>
        device ? `鏡頭已中斷連線，改用「${device}」` : "鏡頭已中斷連線，已改用其他鏡頭",
      missing: "找不到鏡頭，接上後會自動開啟",
      restored: (device: string) => (device ? `鏡頭已重新開啟（${device}）` : "鏡頭已重新開啟"),
    },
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
    connectionLost: "與會議的連線中斷了。",
    rejoin: "重新加入",
    rejoining: "正在加入…",
    returnHome: "返回主畫面",
  },

  invalidMeeting: {
    title: "請檢查會議代碼",
    body: "網址中的會議代碼不正確，請確認後再試一次，例如 abc-defg-hij。",
    returnHome: "返回主畫面",
  },

  /** 除錯面板（網址加 ?debug=1 才出現，開發用，不算功能）。 */
  debug: {
    title: "除錯資訊",
    me: "我",
    agent: "翻譯 Agent",
    agentPresent: "在房間",
    agentAbsent: "不在房間",
    langUnset: "（未設定）",
    hearing: "我聽",
    /** 我聽某位講者的方式；播 AI 譯音時直接顯示 tx 音軌名稱。 */
    modes: {
      original: "原聲",
      waiting: "等待譯音（不播放）",
      fallback: "原聲（無法翻譯）",
    },
    subscribedAudio: "目前訂閱的聲音",
    nothing: "（無）",
    micTrack: (name: string) => `原聲：${name}`,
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
