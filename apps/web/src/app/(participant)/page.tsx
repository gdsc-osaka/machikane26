import { redirect } from "next/navigation";
import { routes } from "@/content/participant/routes";

/** QRコード以外からルートに来た場合は参加登録へ送る */
export default function RootPage() {
  redirect(routes.setup);
}
