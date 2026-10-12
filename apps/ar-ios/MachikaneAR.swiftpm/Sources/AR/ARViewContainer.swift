import RealityKit
import SwiftUI

struct ARViewContainer: UIViewRepresentable {
    @ObservedObject var gameState: GameState

    func makeCoordinator() -> ARSessionCoordinator {
        ARSessionCoordinator(gameState: gameState)
    }

    func makeUIView(context: Context) -> ARView {
        // Keep RealityKit from auto-starting a camera session before the
        // coordinator has checked camera permission and loaded the markers.
        let arView = ARView(
            frame: .zero,
            cameraMode: .ar,
            automaticallyConfigureSession: false
        )
        context.coordinator.attach(to: arView)
        return arView
    }

    func updateUIView(_ uiView: ARView, context: Context) {
        // Propagate reset generation if session was re-initialized
        context.coordinator.checkResetGeneration(gameState.resetGeneration)
    }

    static func dismantleUIView(_ uiView: ARView, coordinator: ARSessionCoordinator) {
        coordinator.detach()
    }
}
