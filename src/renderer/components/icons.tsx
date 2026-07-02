/** Minimal inline stroke-icon set (no icon-font dependency). */
type P = { size?: number; className?: string; style?: React.CSSProperties }
const S = ({ size = 18, className, style, children }: P & { children: React.ReactNode }): JSX.Element => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    style={style}
  >
    {children}
  </svg>
)

export const IconDashboard = (p: P): JSX.Element => (
  <S {...p}>
    <rect x="3" y="3" width="7" height="9" rx="1.5" />
    <rect x="14" y="3" width="7" height="5" rx="1.5" />
    <rect x="14" y="12" width="7" height="9" rx="1.5" />
    <rect x="3" y="16" width="7" height="5" rx="1.5" />
  </S>
)
export const IconGlobe = (p: P): JSX.Element => (
  <S {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c2.5 2.5 2.5 15 0 18M12 3c-2.5 2.5-2.5 15 0 18" />
  </S>
)
export const IconLayers = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M12 3 2 8l10 5 10-5-10-5Z" />
    <path d="M2 13l10 5 10-5M2 18l10 5 10-5" />
  </S>
)
export const IconActivity = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M3 12h4l3 8 4-16 3 8h4" />
  </S>
)
export const IconTerminal = (p: P): JSX.Element => (
  <S {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M7 9l3 3-3 3M13 15h4" />
  </S>
)
export const IconSettings = (p: P): JSX.Element => (
  <S {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" />
  </S>
)
export const IconBolt = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" />
  </S>
)
export const IconShield = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3Z" />
  </S>
)
export const IconRefresh = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M21 12a9 9 0 1 1-2.6-6.4M21 3v5h-5" />
  </S>
)
export const IconPlus = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M12 5v14M5 12h14" />
  </S>
)
export const IconTrash = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
  </S>
)
export const IconPower = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M12 3v9M6.4 6.4a9 9 0 1 0 11.2 0" />
  </S>
)
/** Two interlocking links — the "connected / locked-in" glyph. */
export const IconLink = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M9.5 12h5" />
    <path d="M10.5 8H8a4 4 0 0 0 0 8h2.5" />
    <path d="M13.5 8H16a4 4 0 0 1 0 8h-2.5" />
  </S>
)
export const IconDownload = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M12 3v12m0 0 4-4m-4 4-4-4M4 21h16" />
  </S>
)
export const IconMin = (): JSX.Element => (
  <svg width="12" height="12" viewBox="0 0 12 12">
    <path d="M2 6h8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
)
export const IconMax = (): JSX.Element => (
  <svg width="12" height="12" viewBox="0 0 12 12">
    <rect x="2.5" y="2.5" width="7" height="7" rx="1.2" stroke="currentColor" strokeWidth="1.3" fill="none" />
  </svg>
)
export const IconClose = (): JSX.Element => (
  <svg width="12" height="12" viewBox="0 0 12 12">
    <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
)
export const IconRoute = (p: P): JSX.Element => (
  <S {...p}>
    <circle cx="6" cy="19" r="2.5" />
    <circle cx="18" cy="5" r="2.5" />
    <path d="M8.5 19H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5" />
  </S>
)
export const IconStar = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L4.5 9.7l5.9-.9L12 3.5Z" />
  </S>
)
export const IconChevron = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M9 6l6 6-6 6" />
  </S>
)
export const IconGrip = (p: P): JSX.Element => (
  <S {...p}>
    <circle cx="9" cy="6" r="1" />
    <circle cx="15" cy="6" r="1" />
    <circle cx="9" cy="12" r="1" />
    <circle cx="15" cy="12" r="1" />
    <circle cx="9" cy="18" r="1" />
    <circle cx="15" cy="18" r="1" />
  </S>
)
export const IconArrowUp = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M12 19V5M5 12l7-7 7 7" />
  </S>
)
export const IconArrowDown = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M12 5v14M5 12l7 7 7-7" />
  </S>
)
export const IconEdit = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3Z" />
    <path d="M13.5 6.5l3 3" />
  </S>
)
export const IconCopy = (p: P): JSX.Element => (
  <S {...p}>
    <rect x="9" y="9" width="12" height="12" rx="2" />
    <path d="M5 15V5a2 2 0 0 1 2-2h8" />
  </S>
)
export const IconQr = (p: P): JSX.Element => (
  <S {...p}>
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <path d="M14 14h3v3M20 14v.01M17 20v.01M20 20v.01M20 17h.01" />
  </S>
)
export const IconSearch = (p: P): JSX.Element => (
  <S {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="M21 21l-4.3-4.3" />
  </S>
)
export const IconClose2 = (p: P): JSX.Element => (
  <S {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </S>
)
export const IconApp = (p: P): JSX.Element => (
  <S {...p}>
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" />
  </S>
)
export const IconInfo = (p: P): JSX.Element => (
  <S {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8v.01" />
  </S>
)
