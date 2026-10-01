// 背景色、フォントのみ

export default function StaffLayout({ children }: LayoutProps<"/staff">) {
  return <div className="min-h-screen">{children}</div>;
}
