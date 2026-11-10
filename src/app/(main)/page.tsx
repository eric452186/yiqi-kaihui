import { HomeActions } from "@/components/home/HomeActions";
import { HomeClock } from "@/components/home/HomeClock";
import { HomeIllustration } from "@/components/home/HomeIllustration";
import { Logo } from "@/components/ui/Logo";
import { strings } from "@/lib/strings";

export default function HomePage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 shrink-0 items-center justify-between px-4">
        <Logo />
        <HomeClock />
      </header>

      <main className="flex flex-1 flex-col items-center px-6 pt-[clamp(1.5rem,6vh,4.5rem)] pb-12">
        <div className="w-full max-w-[600px]">
          <h1 className="text-center text-[44px] leading-[52px] text-balance break-keep text-on-surface wrap-anywhere max-sm:text-[32px] max-sm:leading-10">
            {strings.home.title}
          </h1>
          <p className="mt-4 text-center text-[22px] leading-7 text-balance break-keep text-on-surface-variant wrap-anywhere max-sm:text-lg">
            {strings.home.subtitle}
          </p>
          <HomeActions />
          <hr className="mt-8 border-outline-variant" />
        </div>

        <figure className="mt-10 flex flex-col items-center text-center">
          <HomeIllustration className="size-[248px] max-sm:size-[200px]" />
          <figcaption className="mt-6 max-w-[360px]">
            <span className="block text-2xl text-on-surface">{strings.home.featureTitle}</span>
            <span className="mt-2 block text-sm leading-5 text-balance break-keep text-on-surface-variant wrap-anywhere">
              {strings.home.featureBody}
            </span>
          </figcaption>
        </figure>
      </main>
    </div>
  );
}
