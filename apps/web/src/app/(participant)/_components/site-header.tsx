import { LabLogoIcon, SparkleIcon } from "./icons";
import { TeamBadge } from "./team-badge";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-10 bg-gradient-to-r from-header-from to-header-to">
      <div className="mx-auto flex h-[50px] w-full max-w-[393px] items-center gap-2 px-4">
        <LabLogoIcon className="h-[44px] w-[52px] shrink-0 text-white" />
        <span className="text-header font-bold tracking-[0.06em] text-white">
          宇宙観測研究室
        </span>
        <SparkleIcon className="h-3 w-3 shrink-0 text-white/85" />
        <TeamBadge />
      </div>
      <div className="h-[1.5px] bg-gradient-to-r from-accent-bright/20 via-[#5ab8ff] to-accent-purple/20" />
    </header>
  );
}
