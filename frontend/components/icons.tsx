import { ROLES } from "@/lib/roles";

function Icon({ paths, className = "size-5" }: { paths: string[]; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.75}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

const UI = {
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  collapse: ["M15 6l-6 6 6 6"],
  expand: ["M9 6l6 6-6 6"],
  plus: ["M12 5v14", "M5 12h14"],
  sun: ["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z", "M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5"],
  moon: ["M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"],
} as const;

export const UiIcon = ({ name, className }: { name: keyof typeof UI; className?: string }) => (
  <Icon paths={[...UI[name]]} className={className} />
);

export function RoleMark({ agent }: { agent: string }) {
  return (
    <span className="role-mark" style={{ backgroundColor: `var(--role-${agent in ROLES ? agent : "product"})` }}>
      <Icon paths={ROLES[agent]?.icon ?? []} className="size-4" />
    </span>
  );
}
