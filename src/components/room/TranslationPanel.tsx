"use client";

import { Dropdown } from "@/components/ui/Dropdown";
import { Icon } from "@/components/ui/Icon";
import { strings } from "@/lib/strings";
import { PREFERRED_LANG_OPTIONS, type PreferredLang } from "@/lib/translationLanguages";
import { SidePanel } from "./SidePanel";
import { TranslationIllustration } from "./TranslationIllustration";

/** 語音翻譯面板：「你偏好的語言」＝原文或一種語言；每人自己選。 */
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
      badge={
        <span className="rounded-[4px] bg-active px-1.5 py-0.5 text-sm leading-5 font-medium text-on-active">
          {strings.translation.beta}
        </span>
      }
    >
      <div className="flex flex-1 flex-col px-6 pb-6">
        <TranslationIllustration className="mx-auto mt-1 w-full max-w-[280px]" />
        <h3 className="mt-4 text-center text-lg leading-6 text-on-dark">
          {strings.translation.heading}
        </h3>

        <div className="mt-6">
          <Dropdown
            options={PREFERRED_LANG_OPTIONS}
            value={lang}
            onChange={onChangeLang}
            menuLabel={strings.translation.preferredLanguage}
            reservedBottom={80}
            triggerClassName="group focus-ring relative flex h-14 w-full items-center gap-3 rounded-full border border-outline-dark pr-3 pl-4 text-left text-base text-on-dark hover:border-on-dark aria-expanded:border-active aria-expanded:shadow-[inset_0_0_0_1px_var(--color-active)]"
            renderTrigger={({ selected }) => (
              <>
                <span className="pointer-events-none absolute -top-2 left-5 bg-panel px-1 text-xs leading-4 text-on-dark-variant group-aria-expanded:text-active">
                  {strings.translation.preferredLanguage}
                </span>
                <Icon name="hearing" className="text-on-dark-variant" />
                <span className="min-w-0 flex-1 truncate">{selected?.label}</span>
                <Icon
                  name="arrow_drop_down"
                  className="transition-transform group-aria-expanded:rotate-180"
                />
              </>
            )}
            menuClassName="scrollbar-thin overflow-y-auto rounded-xl bg-menu py-2 shadow-[0_4px_8px_3px_rgb(0_0_0/0.15),0_1px_3px_rgb(0_0_0/0.3)] outline-none"
            optionClassName="flex h-12 shrink-0 items-center px-4 text-base text-on-dark not-aria-selected:data-active:bg-white/8 aria-selected:bg-selected-dark"
          />
        </div>

        <div className="mt-4 flex items-start gap-4 rounded-2xl bg-info p-4 text-sm leading-5 text-on-info">
          <Icon name="headphones" />
          <p className="pt-0.5">{strings.translation.headphonesHint}</p>
        </div>

        <p className="mt-auto pt-8 text-center text-sm text-on-dark-variant">
          {strings.translation.delayNote}
        </p>
      </div>
    </SidePanel>
  );
}
