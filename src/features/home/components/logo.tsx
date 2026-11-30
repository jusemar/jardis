import { MARCA as brand } from "@/constants/marca";

// Logotipo do protótipo, preservado sem alterações visuais.
export function Logo() {
  return (
    <a className="logo" href="#inicio" aria-label={brand + " — início"}>
      <svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true">
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="3.8"
          strokeLinejoin="bevel"
        >
          <path d="M6 8h27v15L21 35H9" />
          <path d="M6 15h20v5L15 31H6" />
          <path d="M6 22h11l-7 7" />
        </g>
      </svg>
      {brand.toUpperCase()}
    </a>
  );
}
