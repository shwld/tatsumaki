import { useTranslation } from "react-i18next";
import type { StoryReviewUrl } from "../../domain/entities/story-review-url";
import { FocusHint } from "./focus-hint";
import { GitHubMark } from "./github-mark";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

const ICON_BUTTON_CLASS =
  "ui-focus ui-hit-target relative inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-gray-600 hover:text-gray-900";

/** One icon that leads to where a story is reviewed; nothing without a URL. */
export function ReviewUrlsIcon({
  reviewUrls,
}: {
  reviewUrls: StoryReviewUrl[] | undefined;
}) {
  const { t } = useTranslation();
  const [first, ...rest] = reviewUrls ?? [];
  if (!first) return null;

  if (rest.length === 0) {
    return (
      <FocusHint text={first.url}>
        <a
          href={first.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("reviewUrls.open", { url: first.url })}
          className={ICON_BUTTON_CLASS}
        >
          <GitHubMark className="size-4" />
        </a>
      </FocusHint>
    );
  }

  const total = rest.length + 1;
  const name = t("reviewUrls.list", { total });
  return (
    <Popover>
      <FocusHint text={name}>
        <PopoverTrigger asChild>
          <button type="button" aria-label={name} className={ICON_BUTTON_CLASS}>
            <GitHubMark className="size-4" />
            <span
              aria-hidden="true"
              className="absolute -right-1 -bottom-1 min-w-3 rounded-full bg-gray-900 px-0.5 text-center text-[10px] leading-3 font-semibold text-white"
            >
              {total}
            </span>
          </button>
        </PopoverTrigger>
      </FocusHint>
      <PopoverContent
        collisionPadding={8}
        aria-label={name}
        className="max-h-[var(--radix-popover-content-available-height)] max-w-[var(--radix-popover-content-available-width)] overflow-y-auto p-2"
        // Events from a portal still reach the row that opened it.
        onClick={(event) => event.stopPropagation()}
      >
        <ul className="flex flex-col gap-1">
          {[first, ...rest].map((entry) => (
            <li key={entry.url}>
              <a
                href={entry.url}
                target="_blank"
                rel="noopener noreferrer"
                className="ui-link ui-focus ui-hit-target text-xs break-all"
              >
                {entry.url}
              </a>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
