export function Brand({ size = 28, symbolOnly = false }: { size?: number; symbolOnly?: boolean }) {
  return (
    <span className="brand">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="9" fill="#344f3d" />
        <path
          d="M11.5 8.5v15h9.5"
          fill="none"
          stroke="#f7f6f2"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {!symbolOnly && (
        <span className="wordmark">
          LIVORAA <span>OS</span>
        </span>
      )}
    </span>
  )
}
