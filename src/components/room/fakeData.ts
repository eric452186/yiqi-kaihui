import { NATIVE_LANG } from "@/lib/config";
import { strings } from "@/lib/strings";
import {
  getSourceLanguageLabel,
  type PreferredLang,
  type SupportedLang,
} from "@/lib/translationLanguages";

/**
 * 階段 1 的假資料（靜態畫面用）。階段 2 換成真的參與者與裝置、階段 4 換成真的字幕後刪除。
 * 假字幕與講者標籤已照 CLAUDE.md「語言規則」過濾，方便預覽各種語言下的畫面。
 */

export interface FakeParticipant {
  id: string;
  name: string;
  lang: SupportedLang;
  micOn: boolean;
  speaking: boolean;
}

export const FAKE_PARTICIPANTS: readonly FakeParticipant[] = [
  { id: "fake-yijun", name: "陳怡君", lang: "zh-Hant", micOn: true, speaking: true },
  { id: "fake-emily", name: "Emily Carter", lang: "en", micOn: true, speaking: false },
  { id: "fake-kenta", name: "佐藤健太", lang: "ja", micOn: false, speaking: false },
];

/** 會前預覽的假裝置清單（階段 2 換成瀏覽器回報的真實裝置）。 */
export const FAKE_DEVICES = {
  microphones: [
    { value: "default-mic", label: "預設 - MacBook Pro 麥克風" },
    { value: "airpods-mic", label: "AirPods Pro" },
  ],
  speakers: [
    { value: "default-speaker", label: "預設 - MacBook Pro 喇叭" },
    { value: "airpods-speaker", label: "AirPods Pro" },
  ],
  cameras: [
    { value: "facetime", label: "FaceTime HD 相機" },
    { value: "external-camera", label: "外接 USB 鏡頭" },
  ],
} as const;

interface FakeUtterance {
  id: string;
  speakerId: string;
  final: boolean;
  /** 各目標語言的譯文；講者自己的語言不需要（同語言不翻譯）。 */
  text: Partial<Record<SupportedLang, string>>;
}

export const FAKE_UTTERANCES: readonly FakeUtterance[] = [
  {
    id: "u1",
    speakerId: "fake-emily",
    final: true,
    text: {
      "zh-Hant": "謝謝大家，我先分享專案的時程。",
      "zh-Hans": "谢谢大家，我先分享项目的时间表。",
      ja: "皆さん、ありがとうございます。まずプロジェクトのスケジュールを共有します。",
      ko: "모두 감사합니다. 먼저 프로젝트 일정을 공유하겠습니다.",
      es: "Gracias a todos. Primero compartiré el cronograma del proyecto.",
      fr: "Merci à tous. Je vais d'abord présenter le calendrier du projet.",
      de: "Danke an alle. Ich zeige zuerst den Projektzeitplan.",
      it: "Grazie a tutti. Prima condivido la tempistica del progetto.",
      "pt-BR": "Obrigada a todos. Primeiro vou compartilhar o cronograma do projeto.",
      vi: "Cảm ơn mọi người. Trước tiên, tôi xin chia sẻ tiến độ dự án.",
      th: "ขอบคุณทุกคนค่ะ ขอแชร์ไทม์ไลน์ของโปรเจกต์ก่อนนะคะ",
      id: "Terima kasih semuanya. Saya akan membagikan jadwal proyek terlebih dahulu.",
    },
  },
  {
    id: "u2",
    speakerId: "fake-yijun",
    final: true,
    text: {
      "zh-Hans": "好的，我们先看这一季的进度。",
      en: "Okay, let's look at this quarter's progress first.",
      ja: "では、まず今四半期の進捗を見ていきましょう。",
      ko: "좋아요, 먼저 이번 분기 진행 상황을 살펴보죠.",
      es: "Bien, primero veamos el avance de este trimestre.",
      fr: "D'accord, regardons d'abord l'avancement de ce trimestre.",
      de: "Gut, schauen wir uns zuerst den Fortschritt in diesem Quartal an.",
      it: "Bene, vediamo prima i progressi di questo trimestre.",
      "pt-BR": "Certo, vamos ver primeiro o progresso deste trimestre.",
      vi: "Được rồi, trước tiên chúng ta hãy xem tiến độ của quý này.",
      th: "โอเค งั้นเรามาดูความคืบหน้าของไตรมาสนี้กันก่อน",
      id: "Baik, mari kita lihat dulu progres kuartal ini.",
    },
  },
  {
    id: "u3",
    speakerId: "fake-yijun",
    final: false,
    text: {
      "zh-Hans": "上个月我们新增了三种语言，用户的反馈都很正面",
      en: "Last month we added three new languages, and user feedback has been very positive",
      ja: "先月は新しく3つの言語を追加し、ユーザーの反応もとても好評です",
      ko: "지난달에 세 가지 언어를 새로 추가했는데, 사용자 반응이 매우 긍정적입니다",
      es: "El mes pasado añadimos tres idiomas nuevos y los comentarios de los usuarios han sido muy positivos",
      fr: "Le mois dernier, nous avons ajouté trois nouvelles langues et les retours des utilisateurs sont très positifs",
      de: "Letzten Monat haben wir drei neue Sprachen hinzugefügt, und das Feedback der Nutzer ist sehr positiv",
      it: "Il mese scorso abbiamo aggiunto tre nuove lingue e il feedback degli utenti è molto positivo",
      "pt-BR": "No mês passado adicionamos três novos idiomas, e o retorno dos usuários tem sido muito positivo",
      vi: "Tháng trước chúng tôi đã thêm ba ngôn ngữ mới, và phản hồi của người dùng rất tích cực",
      th: "เดือนที่แล้วเราเพิ่มภาษาใหม่สามภาษา และผู้ใช้ก็ตอบรับดีมาก",
      id: "Bulan lalu kami menambahkan tiga bahasa baru, dan tanggapan pengguna sangat positif",
    },
  },
];

export interface CaptionSegment {
  id: string;
  speakerId: string;
  speakerName: string;
  /** 講者實際說的語言（之後由 Live Translate 偵測；假資料用講者的 lang）。 */
  sourceLang: string;
  text: string;
  final: boolean;
}

/** 我看得到的假字幕：我選原文 → 沒有；講者和我同語言 → 不顯示；最多最近 3 段。 */
export function fakeCaptionsFor(myLang: PreferredLang): CaptionSegment[] {
  if (myLang === NATIVE_LANG) return [];
  const segments: CaptionSegment[] = [];
  for (const utterance of FAKE_UTTERANCES) {
    const speaker = FAKE_PARTICIPANTS.find((p) => p.id === utterance.speakerId);
    const text = utterance.text[myLang];
    if (!speaker || speaker.lang === myLang || !text) continue;
    segments.push({
      id: utterance.id,
      speakerId: speaker.id,
      speakerName: speaker.name,
      sourceLang: speaker.lang,
      text,
      final: utterance.final,
    });
  }
  return segments.slice(-3);
}

/** 講者格子右上的標籤：正在把這位講者翻成我的語言時顯示「翻譯自Z」。 */
export function fakeTranslationLabel(
  participant: FakeParticipant,
  myLang: PreferredLang,
): string | null {
  if (myLang === NATIVE_LANG || participant.lang === myLang) return null;
  if (!participant.speaking || !participant.micOn) return null;
  const source = getSourceLanguageLabel(participant.lang);
  return source ? strings.room.translatedFrom(source) : strings.room.translating;
}
