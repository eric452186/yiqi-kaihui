"use client";

import { Dropdown } from "@/components/ui/Dropdown";
import { Icon } from "@/components/ui/Icon";
import { strings } from "@/lib/strings";
import { PREFERRED_LANG_OPTIONS, type PreferredLang } from "@/lib/translationLanguages";
import { SidePanel } from "./SidePanel";

/**
 * 語音翻譯面板：「你偏好的語言」＝原文或一種語言；每人自己選。
 * （2026-11-14 使用者要求：標題旁的 Beta 標籤與上方的插圖拿掉。）
 */
export function TranslationPanel({
  lang,
  onChangeLang,
  onClose,
}: {
  lang: PreferredLang;
  onChangeLang: (lang: PreferredLang) => void;
  onClose: () => void;
}) {
  return (
    <SidePanel
      title={strings.translation.title}
      closeLabel={strings.translation.close}
      onClose={onClose}
    >
      <div className="flex flex-1 flex-col px-6 pt-6 pb-6">
        <h3 className="text-center font-display text-lg leading-7 font-bold text-cream">
          {strings.translation.heading}
        </h3>

        <div className="mt-6">
          <Dropdown
            options={PREFERRED_LANG_OPTIONS}
            value={lang}
            onChange={onChangeLang}
            menuLabel={strings.translation.preferredLanguage}
            reservedBottom={80}
            triggerClassName="group focus-ring flex h-16 w-full items-center gap-3 rounded-2xl border border-line-dark bg-raised pr-3.5 pl-3 text-left text-cream hover:border-cream-soft aria-expanded:border-honey"
            renderTrigger={({ selected }) => (
              <>
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-honey/15 text-honey">
                  <Icon name="globe" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="pointer-events-none text-xs leading-4 text-cream-soft group-aria-expanded:text-honey">
                    {strings.translation.preferredLanguage}
                  </span>
                  <span className="mt-0.5 truncate text-base leading-6 font-semibold">
                    {selected?.label}
                  </span>
                </span>
                <Icon
                  name="chevron-down"
                  className="text-cream-soft transition-transform group-aria-expanded:rotate-180"
                />
              </>
            )}
            menuClassName="scrollbar-thin overflow-y-auto rounded-[14px] border border-line-dark bg-raised p-1.5 shadow-[0_16px_40px_rgb(0_0_0/0.55)] outline-none"
            optionClassName="flex h-11 shrink-0 items-center rounded-lg px-3 text-[15px] text-cream not-aria-selected:data-active:bg-white/8 aria-selected:bg-honey/15 aria-selected:font-semibold aria-selected:text-honey"
          />
        </div>

        <div className="mt-4 flex items-start gap-3 rounded-2xl border border-line-dark p-4 text-sm leading-6 text-cream-soft">
          <Icon name="headphones" className="mt-0.5 text-honey" />
          <p>{strings.translation.headphonesHint}</p>
        </div>

        <p className="mt-auto pt-8 text-center text-[13px] text-cream-soft">
          {strings.translation.delayNote}
        </p>
      </div>
    </SidePanel>
  );
}
