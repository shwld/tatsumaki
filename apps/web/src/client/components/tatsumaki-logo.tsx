type TatsumakiLogoProps = {
  className?: string;
};

/**
 * tatsumaki のロゴマーク（story #548）。3 本のバーを左右に揺らして積んだ竜巻。
 * 塗りは currentColor なので、置いた場所の文字色（ライト/ダーク）に合わせて変わる。
 */
export function TatsumakiLogo({ className }: TatsumakiLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="3.5" width="20" height="4.5" rx="2.25" />
      <rect x="8" y="10" width="13" height="4.5" rx="2.25" />
      <rect x="8.25" y="16.5" width="7" height="4.5" rx="2.25" />
    </svg>
  );
}
