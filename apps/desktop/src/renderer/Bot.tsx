// Ofisdagi g'ildirakli robotning kichik ikonkasi (rol rangida).
export function Bot({ color, size = 36 }: { color: string; size?: number }) {
  return (
    <svg width={size} height={size * 1.25} viewBox="0 0 40 50" aria-hidden style={{ flex: 'none' }}>
      <line x1="20" y1="3" x2="20" y2="9" stroke="#8E8E94" strokeWidth="2" />
      <circle cx="20" cy="3" r="3" fill={color} />
      <rect x="6" y="8" width="28" height="18" rx="8" fill="#EDEDEF" />
      <rect x="10" y="12" width="20" height="10" rx="5" fill="#0B0B0C" />
      <circle cx="15" cy="17" r="2.2" fill={color} /><circle cx="25" cy="17" r="2.2" fill={color} />
      <rect x="9" y="28" width="22" height="13" rx="6" fill={color} />
      <circle cx="20" cy="45" r="5" fill="#2A2A2E" stroke="#6E6E74" strokeWidth="2" />
    </svg>
  );
}
