import SwiftUI
import CoreImage.CIFilterBuiltins

/// Simple anonymous device setup, with the legacy credential flow available for existing installations.
struct DeviceControlSetupSection: View {
    @ObservedObject var control: DeviceControlService
    @State private var anonymousURL = ""
    @State private var anonymousSlot = "A"
    @State private var showTakeover = false
    @StateObject private var networkDiagnostic = LocalNetworkDiagnostic()
    @State private var url = ""
    @State private var clientId = ""
    @State private var slot = "A"
    @State private var credential = ""
    var body: some View {
        Section("AR端末の接続") {
            Text(control.status)
            if let diagnostic = control.lastTransportFailure {
                Text("通信診断: \(diagnostic)")
                    .font(.caption).foregroundStyle(.secondary)
            }
            TextField("Serverのリンク（https://…）", text: $anonymousURL).textInputAutocapitalization(.never).autocorrectionDisabled()
            Picker("チーム", selection: $anonymousSlot) { ForEach(["A", "B", "C", "D"], id: \.self) { Text($0) } }
            Button(control.usesAnonymousDevice && control.isEnabled ? "チームを変更" : "リンクを使って接続") {
                control.configureAnonymous(urlString: anonymousURL, slot: anonymousSlot)
            }.disabled(control.isClaimPending)
            Text("チームが使用中の場合は上書きの確認が表示されます。")
                .font(.caption).foregroundStyle(.secondary)
            DisclosureGroup("ローカル通信の確認") {
                Text("入力したローカルIPv4にTCPとHTTPSで接続します。ゲームの指示や認証情報は送りません。")
                    .font(.caption).foregroundStyle(.secondary)
                Button("ローカル通信を確認") { networkDiagnostic.start(anonymousURL) }
                    .disabled(networkDiagnostic.isRunning)
                if !networkDiagnostic.tcpResult.isEmpty { Text(networkDiagnostic.tcpResult).font(.caption) }
                if !networkDiagnostic.httpsResult.isEmpty { Text(networkDiagnostic.httpsResult).font(.caption) }
            }
            DisclosureGroup("高度な設定（登録済み端末）") {
                TextField("wss://…/ws/device-control", text: $url).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("登録済み端末clientId", text: $clientId).textInputAutocapitalization(.never).autocorrectionDisabled()
                Picker("固定チーム", selection: $slot) { ForEach(["A", "B", "C", "D"], id: \.self) { Text($0) } }
                SecureField(control.hasCredential ? "credential（変更時のみ入力）" : "登録時に発行されたcredential", text: $credential)
                Text("登録済み端末の認証情報はKeychainに保存します。")
                    .font(.caption).foregroundStyle(.secondary)
                Button("登録済み端末として接続") {
                    control.configure(urlString: url, clientId: clientId, slot: slot, token: credential)
                    credential = ""
                }
            }
            Button("管理接続とゲーム接続を停止") { control.stop(clearGame: true) }
        }
        .onAppear {
            anonymousURL = control.anonymousSavedURL
            anonymousSlot = control.usesAnonymousDevice ? control.selectedAnonymousTeam : control.anonymousSavedSlot
            url = control.savedURL; clientId = control.savedClientId; slot = control.savedSlot
            showTakeover = control.teamConflict != nil
        }
        .onDisappear { networkDiagnostic.cancel() }
        .onChange(of: control.teamConflict) { conflict in showTakeover = conflict != nil }
        .onChange(of: control.selectedAnonymousTeam) { team in anonymousSlot = team }
        .onChange(of: control.isClaimPending) { pending in
            if !pending && control.teamConflict == nil { anonymousSlot = control.selectedAnonymousTeam }
        }
        .alert("このチームはすでに使用されています", isPresented: $showTakeover) {
            Button("キャンセル", role: .cancel) {
                control.cancelTeamTakeover(); anonymousSlot = control.anonymousSavedSlot
            }
            Button("上書きする", role: .destructive) { control.confirmTeamTakeover() }
        } message: {
            Text("チーム\(control.teamConflict?.team ?? anonymousSlot)をこのiPadに切り替えますか？ ほかの端末は切断されます。")
        }
    }
}

/// READY follows actual view appearance, and is correlated with the currently valid issue ID.
struct DeviceJoinQRView: View {
    @ObservedObject var control: DeviceControlService
    @State private var isVisible = false
    let issue: String
    let team: String
    let image: UIImage?
    let openSettings: () -> Void
    init(control: DeviceControlService, issue: String, team: String, url: String, openSettings: @escaping () -> Void) {
        self.control = control; self.issue = issue; self.team = team
        self.openSettings = openSettings
        let filter = CIFilter.qrCodeGenerator(); filter.message = Data(url.utf8); filter.correctionLevel = "M"
        if let output = filter.outputImage, let cg = CIContext().createCGImage(output, from: output.extent) {
            image = UIImage(cgImage: cg)
        } else { image = nil }
    }
    var body: some View {
        VStack(spacing: 12) {
            Text("TEAM \(team)").font(.title2.bold())
            if let image {
                Image(uiImage: image).interpolation(.none).resizable().scaledToFit()
                    .frame(width: 250, height: 250).padding(16).background(.white)
                    .onAppear {
                        isVisible = true
                        // Allow a display frame after appearance. A hidden/replaced view must not send READY.
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                            if isVisible { control.qrRendered(issue: issue, succeeded: true) }
                        }
                    }
            } else {
                Text("QRを表示できません。スタッフにお知らせください。")
                    .onAppear { control.qrRendered(issue: issue, succeeded: false) }
            }
            Text("QRを読み取り、ラボサイトにアクセス")
                .font(.headline)
                .multilineTextAlignment(.center)
            Text("※各チーム1台でのアクセスをお願いします")
                .font(.subheadline)
                .multilineTextAlignment(.center)
            Button("観測モードに移行") { control.enterExperience() }
                .buttonStyle(.borderedProminent)
            if !control.managementOnline {
                Button("運営・端末設定", action: openSettings)
                    .buttonStyle(.bordered)
            }
        }.padding(24).background(.black.opacity(0.88), in: RoundedRectangle(cornerRadius: 12))
            .onDisappear { isVisible = false; control.qrHidden(issue: issue) }
    }
}
