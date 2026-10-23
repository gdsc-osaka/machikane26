# ゲージ修正済み採用版（2026-10-21 snapshot）

[起動・編集・録画・再開手順](../../docs/production/ADOPTED_PREVIEW_RESUME.md)。Node.js 22+で ../../tools/adopted-preview から npm ci / npm run install:browser / npm start。ブラウザーで13区間101.95秒を連続再生します。

E01の穴着色、冒頭の連続性、E07の相対投影（仰角45°・PURPLE保持）、E22の粒子と同時の色変化、E23ゲージの前進→スリップ→再スキャン、E37の水平HUDを含みます。採用原版は比較用modules/に保持しています。

これは制作プレビューです。iPad実機/RealityKit/本番通信/音響・会場LEDは未統合・未検証。Swift本体の仰角・判定・通信仕様を自動的に変更しません。SOURCE_MANIFEST.jsonに採用元とSHA256を記録しています。
