export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="6" fill="#0B1F3A" />
      <path
        d="M16 6C11.58 6 8 9.48 8 13.78C8 19.35 16 26 16 26C16 26 24 19.35 24 13.78C24 9.48 20.42 6 16 6Z"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M13 13.5C13 11.84 14.34 10.5 16 10.5C17.66 10.5 19 11.84 19 13.5"
        stroke="#00A86B"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="16" cy="14" r="1.75" fill="#00A86B" />
    </svg>
  );
}
