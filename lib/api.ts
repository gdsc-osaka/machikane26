// 画面が使う GameApi の実体。
// 本物の Game Server に繋ぐときは、ここを HttpGameApi に差し替えるだけでよい。
import { GameApi } from "./GameApi";
import { mockGameApi } from "./mockApi";

export const api: GameApi = mockGameApi;
