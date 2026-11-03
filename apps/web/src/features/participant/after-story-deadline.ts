/**
 * 後日談を読める期限（2026年12月31日の終わり、日本時間）。後日談は参加者Cookieなしで、URLを知っている人なら
 * 誰でも読める。期限だけは残し、本番では統合Worker（cloudflare/router.ts）も同じ時刻で配信を止める。
 * Game Server の `AFTER_STORY_AVAILABLE_UNTIL` と同じ値（cloudflare/tests/router.test.cjs で照合）。
 */
export const AFTER_STORY_PUBLIC_UNTIL = "2027-01-01T00:00:00+09:00";
