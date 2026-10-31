/**
 * 8 後日談の文言。design/web_redesign_svg/svg/23_after_story_1〜3.svg に合わせている。
 *
 * 1枚目は物語の続き（フィクション）、2・3枚目は実際の天体と研究の解説。
 * 物語の通信記録を現実の観測データとして見せないよう、帯と色（紫／緑）で前後半を分ける。
 * 宇宙人の姿や、翻訳済みのメッセージは出さない。
 *
 * NOVA の発言は、カード1枚が配列1つ。配列の要素ごとに改行する。
 */

export const afterStoryMeta = {
  title: "あの信号の、その後 | PROXIMA b",
  description: "追加の研究記録。物語の続きと、プロキシマ・ケンタウリbの解説です。",
} as const;

export const nova = { name: "NOVA", role: "研究室AI" } as const;

export const storyStrip = { label: "STORY・物語の続き", note: "この記録はフィクションです" } as const;
export const realStrip = { label: "REAL SPACE・本当の宇宙の話", note: "実際の天体・研究の解説です" } as const;

/** 1 / 3 物語の続き */
export const storyPage = {
  tag: "ARCHIVE・追加の研究記録",
  title: "あの信号の、その後",
  sub: "研究室アーカイブ ／ 記録：NOVA",
  log: {
    eyebrow: "COMMUNICATION LOG",
    title: "通信記録 No.0427",
    badge: "物語内の記録",
    pattern: {
      title: "完成した星の模様",
      detail: ["観測孔 A〜D の記録を", "重ね合わせたもの"],
      source: "信号の発信源",
    },
    wave: {
      title: "受信していた信号の波形",
      before: "停止波　送信前",
      after: "停止波 送信後",
      repeat: "同じ順番の並びがくり返し",
      lights: ["最後の短い", "光の並び"],
    },
  },
  lines: [
    [
      "研究員の皆さんへ。",
      "あのあと、届いた信号をもう一度調べました。すると、同じ順番の並びが、何度も繰り返されていることが分かりました。",
    ],
    [
      "私たちが停止波を送ったあと、その繰り返しは止まりました。研究室には、最後に短い光の並びが記録されています。まだ意味は分かりません。",
      "でも、もし最初の信号が『聞こえますか』だったとしたら……私たちの波は、『聞こえました』という返事になったのかもしれません。",
    ],
    [
      "送ってきたのは、どんな相手なのでしょう。何を伝えたかったのでしょう。今日の記録は、大切に保存します。",
      "皆さんが手伝ってくれた研究には、まだ続きがありそうです。",
    ],
  ],
  next: "本当の宇宙の話へ",
} as const;

/** 2 / 3 プロキシマ・ケンタウリb */
export const realSpacePage = {
  boundary: { eyebrow: "FROM HERE・REAL SPACE", title: ["ここからは、実際の天体に", "ついての解説です"] },
  tag: "Proxima Centauri b",
  title: "プロキシマ・ケンタウリb",
  sub: "物語に登場した惑星は、実在します",
  linesBefore: [
    [
      "物語に登場した、プロキシマ・ケンタウリb。この惑星は、実際にあります。地球から約4.2光年先にあり、プロキシマ・ケンタウリという星の周りを回っています。この星は、太陽を除いて、私たちにいちばん近い恒星です。",
    ],
    [
      "4.2光年は、光でも届くまでに約4.2年かかる距離です。宇宙では近いお隣さんでも、私たちから見ると、とても遠くにあるのですね。",
    ],
  ],
  zone: {
    title: "ハビタブルゾーン",
    sub: "条件がそろえば、地表に液体の水があるかもしれない範囲",
    hot: "熱すぎる",
    habitable: "ハビタブルゾーン",
    cold: "冷たすぎる",
    planet: "b",
  },
  linesAfter: [
    [
      "この惑星は、条件がそろえば、地表に液体の水があるかもしれない場所を回っています。こうした場所を『ハビタブルゾーン』と呼びます。ただし、水や生き物が見つかった、という意味ではありません。どんな空気があるのかなど、まだ調べることがたくさんあります。",
    ],
  ],
  next: "実際に調べられた信号へ",
  back: "物語の続きに戻る",
} as const;

/** 3 / 3 BLC1 */
export const signalPage = {
  tag: "BLC1",
  title: "実際に調べられた不思議な信号",
  sub: "Breakthrough Listen Candidate 1",
  flow: {
    title: "BLC1 が調べられた流れ",
    steps: [
      {
        label: "発見",
        en: "FOUND",
        text: ["2019年にオーストラリアのパークス天文台にて、", "不思議な電波の信号を記録"],
      },
      {
        label: "検証",
        en: "CHECKED",
        text: ["宇宙の誰かが送ったものかもしれない、", "と、何度も詳しく調べた"],
      },
      {
        label: "結論",
        en: "RESULT",
        text: ["地球の機械などが出した電波の影響", "（干渉）と判断された"],
      },
    ],
  },
  lines: [
    [
      "実は、プロキシマ・ケンタウリを調べていた研究者たちが、不思議な電波の信号を見つけたことがあります。名前は『BLC1』。宇宙の誰かが送ったものかもしれないと、詳しく調べられました。",
    ],
    [
      "調べた結果、その信号は、地球の機械などが出した電波の影響だと判断されました。宇宙の生き物から届いた通信が見つかった、という結果ではありませんでした。",
    ],
    [
      "でも、不思議なものを見つけて、すぐに答えを決めず、何度も確かめる。それも、大切な研究です。皆さんが今日、見る方法を変えて、記録を調べたように。",
    ],
  ],
  divider: "STORY / REAL",
  compare: {
    title: "物語と、本当の宇宙",
    story: "物語（フィクション）",
    real: "本当の宇宙",
    rows: [
      ["未知物質・観測孔の装置", "プロキシマ・ケンタウリb は実在"],
      ["届いた通信・最後の光の並び", "生き物や文明は見つかっていない"],
      ["停止波と、その場での送受信", "光や電波は片道 約4.2年かかる"],
      ["相手からの「返事」", "BLC1 は地球由来の電波と判断"],
    ],
  },
  closing: [
    "今日の未知物質や通信、停止波は、物語のために考えたものです。本当のプロキシマ・ケンタウリbで、生き物や文明が見つかったわけではありません。",
    "あそこは、どんな世界なのでしょう。その答えを探す研究は、今も続いています。",
  ],
  sources: {
    heading: "解説の出典",
    checkedAt: "2026年10月23日確認",
    items: [
      {
        site: "ESO",
        title: "Follow a Live Planet Hunt!",
        about: "距離と母星の位置づけ",
        url: "https://www.eso.org/public/announcements/ann16002/",
      },
      {
        site: "NASA",
        title: "ESO Discovers Earth-Size Planet in Habitable Zone of Nearest Star",
        about: "惑星とハビタブルゾーン",
        url: "https://science.nasa.gov/universe/exoplanets/eso-discovers-earth-size-planet-in-habitable-zone-of-nearest-star/",
      },
      {
        site: "NASA",
        title: "An Earth-like Atmosphere May Not Survive Proxima b’s Orbit",
        about: "大気と居住可能性の課題",
        url: "https://www.nasa.gov/science-research/heliophysics/an-earth-like-atmosphere-may-not-survive-proxima-bs-orbit/",
      },
      {
        site: "Berkeley SETI Research Center",
        title: "BLC1 - Breakthrough Listen’s First “Signal of Interest”",
        about: "候補信号の検証と地球由来の干渉という結論",
        url: "https://seti.berkeley.edu/blc1/overview.html",
      },
    ],
  },
  back: "研究室アーカイブに戻る",
} as const;
