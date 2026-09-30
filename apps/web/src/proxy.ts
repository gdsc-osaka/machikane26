import { NextRequest, NextResponse } from "next/server";

/**
 * スタッフ画面にだけ Basic 認証をかける。
 *
 * Next 16 で middleware は proxy に改称された（middleware は非推奨）。
 *
 * スタッフ画面は進行の強制変更やセッションリセットができるため、
 * URLを知っているだけの第三者に開かれていてはいけない。
 * 一方で参加者WebはQRから誰でも開ける必要があるので、対象は
 * /staff 配下だけに限定する。
 *
 * パスワードは STAFF_PASSWORD 環境変数から読む。リポジトリには置かない。
 * ユーザー名は検証しない（当日スタッフが任意の文字を入れて通れるようにするため）。
 */
export const config = {
  matcher: ["/staff/:path*"],
};

/** 文字列比較にかかる時間から正解の手がかりが漏れないようにする */
function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

const UNAUTHORIZED = {
  status: 401,
  headers: { "WWW-Authenticate": 'Basic realm="Staff", charset="UTF-8"' },
};

export function proxy(req: NextRequest) {
  const expected = process.env.STAFF_PASSWORD;

  // 未設定なら通さない。設定漏れでスタッフ画面が開いてしまう事故を防ぐ。
  if (!expected) {
    return new NextResponse("STAFF_PASSWORD is not configured on this deployment.", {
      status: 503,
    });
  }

  const header = req.headers.get("authorization");
  if (!header?.startsWith("Basic ")) {
    return new NextResponse("Authentication required.", UNAUTHORIZED);
  }

  let decoded: string;
  try {
    decoded = atob(header.slice("Basic ".length));
  } catch {
    return new NextResponse("Authentication required.", UNAUTHORIZED);
  }

  const separator = decoded.indexOf(":");
  const password = separator >= 0 ? decoded.slice(separator + 1) : "";

  if (!constantTimeEquals(password, expected)) {
    return new NextResponse("Authentication required.", UNAUTHORIZED);
  }

  return NextResponse.next();
}
