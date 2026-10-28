import type { ReactNode } from "react";
import { SiteHeader } from "@/app/(participant)/_components/site-header";
import { SpaceBackground } from "@/app/(participant)/_components/space-background";

export default function ParticipantLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <>
      <SpaceBackground />
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-[393px] flex-1 flex-col pad-page px-4">
        {children}
      </main>
    </>
  );
}
