type SectionIndexProps = {
  label: string;
  anchorIds: readonly string[];
  titles: ReadonlyMap<string, string>;
};

export function SectionIndex({ label, anchorIds, titles }: SectionIndexProps) {
  return (
    <nav aria-label={label}>
      <ul className="flex flex-wrap gap-1 border-b border-gray-200">
        {anchorIds.map((anchorId) => {
          const title = titles.get(anchorId);
          if (title === undefined) return null;
          return (
            <li key={anchorId}>
              <a
                href={`#${anchorId}`}
                className="ui-focus ui-hit-target inline-flex min-h-9 items-center rounded-t-md px-3 py-1 text-sm font-medium text-gray-700 hover:bg-[var(--color-hover)]"
              >
                {title}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
