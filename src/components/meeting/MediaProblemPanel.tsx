import { Icon } from "@/components/ui/Icon";
import type { MediaProblemGroup } from "@/lib/mediaErrors";
import { strings } from "@/lib/strings";

/**
 * 會前預覽：鏡頭／麥克風無法使用時的中文說明與重試方法（預覽畫面下方）。
 * 同一種問題的裝置合併成一段，例如「無法使用鏡頭和麥克風」。
 */
export function MediaProblemPanel({
  group,
  className = "",
}: {
  group: MediaProblemGroup;
  className?: string;
}) {
  const which = group.kinds.length === 2 ? "both" : group.kinds[0];
  const devices = strings.mediaProblem.devices[which];

  let title: string;
  let body: string;
  let steps: readonly string[] = [];
  switch (group.problem) {
    case "denied":
      title = strings.mediaProblem.denied.title(devices);
      body = strings.mediaProblem.denied.body(devices);
      steps = strings.mediaProblem.denied.steps(strings.mediaProblem.denied.siteSettings[which]);
      break;
    case "notFound":
      title = strings.mediaProblem.notFound.title(devices);
      body = strings.mediaProblem.notFound.body(devices);
      break;
    case "inUse":
      title = strings.mediaProblem.inUse.title(devices);
      body = strings.mediaProblem.inUse.body();
      break;
    default:
      title = strings.mediaProblem.other.title(devices);
      body = strings.mediaProblem.other.body();
  }

  return (
    <div
      role="alert"
      data-testid="media-problem"
      data-problem={group.problem}
      className={`flex w-full gap-3 rounded-2xl border border-seal/25 bg-seal-soft px-4 py-3.5 text-left text-on-seal-soft ${className}`}
    >
      <Icon name="alert" className="mt-0.5 text-seal" />
      <div className="min-w-0 text-sm leading-6">
        <p className="text-base font-semibold">{title}</p>
        <p className="mt-1">{body}</p>
        {steps.length > 0 && (
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
