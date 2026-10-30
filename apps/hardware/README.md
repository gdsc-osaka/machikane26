# hardware

音・光・センサーなどを制御するハードウェアクライアントの配置先です。C# / C++ を想定し、game-serverとはWebSocketで通信します。

音PC・LEDは会場共通のHardwareHub（`/ws/hardware`）へ接続します。session・teamの切替は機器側で管理しません。

- [停止波の接続・テスト手順](./docs/stop-wave-test.md): ローカルServerの起動、HELLO、受信JSON、実機の開始・再接続・終了確認。
- [Server側の実装説明](../game-server/docs/hardware-stop-wave.md)

音源（`.wav`）は実行可能ファイル（`.exe`）と同じ階層に配置します。
