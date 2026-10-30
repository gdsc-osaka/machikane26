import SwiftUI
import CoreImage.CIFilterBuiltins

/// Operator-facing configuration for a registered physical iPad. The credential is stored in Keychain.
struct DeviceControlSetupSection: View {
    @ObservedObject var control: DeviceControlService
    @State private var url = ""
    @State private var clientId = ""
    @State private var slot = "A"
    @State private var credential = ""
    var body: some View {
        Section("端末の管理接続") {
            Text(control.status)
            TextField("wss://…/ws/device-control", text: $url).textInputAutocapitalization(.never).autocorrectionDisabled()
            TextField("登録済み端末clientId", text: $clientId).textInputAutocapitalization(.never).autocorrectionDisabled()
            Picker("固定チーム", selection: $slot) { ForEach(["A", "B", "C", "D"], id: \.self) { Text($0) } }
            SecureField(control.hasCredential ? "credential（変更時のみ入力）" : "登録時に発行されたcredential", text: $credential)
            Text("認証情報はこの端末のKeychainに保存します。sessionとQRはサーバーの割当を使用します。")
                .font(.caption).foregroundStyle(.secondary)
            Button("管理接続を開始") {
                control.configure(urlString: url, clientId: clientId, slot: slot, token: credential)
                credential = ""
            }
            Button("管理接続とゲーム接続を停止") { control.stop(clearGame: true) }
        }.onAppear { url = control.savedURL; clientId = control.savedClientId; slot = control.savedSlot }
    }
}

/// READY follows actual view appearance, and is correlated with the currently valid issue ID.
struct DeviceJoinQRView: View {
    @ObservedObject var control: DeviceControlService
    @State private var isVisible = false
    let issue: String
    let team: String
    let image: UIImage?
    init(control: DeviceControlService, issue: String, team: String, url: String) {
        self.control = control; self.issue = issue; self.team = team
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
        }.padding(24).background(.black.opacity(0.88), in: RoundedRectangle(cornerRadius: 12))
            .onDisappear { isVisible = false; control.qrHidden(issue: issue) }
    }
}
