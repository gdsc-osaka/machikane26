// /player/[teamID] のURL。features/player を呼ぶだけ。

export default async function Page({ params }: PageProps<"/player/[teamID]">) {
  const { teamID } = await params;
  return <main>参加者画面（{teamID}）</main>;
}
