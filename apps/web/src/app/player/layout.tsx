// 背景色、フォントのみ

export default function PlayerLayout({ children }: LayoutProps<"/player">) {
  return <div className="min-h-screen">{children}</div>;
}
