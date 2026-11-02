import SwiftUI

/// Local-only presentation controls; the server remains the source of live progress.
struct PrizmDebugMenu: View {
    @ObservedObject var session: ProductionSession
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Label(session.isDebugPreviewActive ? "プレビュー中" : "実際の状態を表示中",
                          systemImage: session.isDebugPreviewActive ? "eye" : "antenna.radiowaves.left.and.right")
                    Text("演出を選ぶと、このiPadだけで確認できます。実際の進行には反映されません。")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }

                if session.isDebugPreviewActive {
                    Section("演出を戻す・進める") {
                        HStack {
                            Button {
                                session.previousDebugPreview()
                                dismiss()
                            } label: {
                                Label("前へ", systemImage: "chevron.left")
                            }
                            Spacer()
                            Text(session.debugPreviewCue.title)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            Spacer()
                            Button {
                                session.nextDebugPreview()
                                dismiss()
                            } label: {
                                Label("次へ", systemImage: "chevron.right")
                                    .labelStyle(.titleAndIcon)
                            }
                        }
                    }
                }

                Section {
                    ForEach(PrizmDebugCue.allCases) { cue in
                        Button {
                            if !session.isDebugPreviewActive { session.startDebugPreview() }
                            session.selectDebugPreview(cue)
                            dismiss()
                        } label: {
                            HStack {
                                Text(cue.title)
                                Spacer()
                                if session.isDebugPreviewActive && session.debugPreviewCue == cue {
                                    Image(systemName: "checkmark").foregroundStyle(.cyan)
                                }
                            }
                            .contentShape(Rectangle())
                        }
                    }
                } header: {
                    Text("演出を選んで確認")
                } footer: {
                    Text("演出を選ぶと画面に戻ります。Prizmをもう一度7回タップすると、このメニューを開けます。")
                }

                Section {
                    Button("床を再スキャンして初回表示を再生") {
                        if !session.isDebugPreviewActive { session.startDebugPreview() }
                        session.selectDebugPreview(.observation)
                        session.rescanFloor()
                        dismiss()
                    }
                } footer: {
                    Text("初回表示のプレビューに切り替わり、床マーカーの再認識が必要です。実際の進行は変わりません。")
                }

                if session.isDebugPreviewActive {
                    Section {
                        Button("プレビューを終了して実際の状態へ戻る") {
                            session.stopDebugPreview()
                            dismiss()
                        }
                    }
                }
            }
            .navigationTitle("Prizm デバッグ")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("閉じる") { dismiss() }
                }
            }
        }
    }
}
