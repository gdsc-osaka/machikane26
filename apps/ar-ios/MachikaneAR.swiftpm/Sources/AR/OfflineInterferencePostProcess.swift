import Foundation
import RealityKit
import Metal
import simd

/// Distorts the rendered camera/mineral image itself; it does not move the AR camera or add UI bars.
final class OfflineInterferencePostProcess {
    private let pipeline: MTLComputePipelineState
    private let lock=NSLock()
    private var uniforms=Uniforms()
    private var installed=false
    private var lastCenter=SIMD2<Float>(0.5,0.5)
    private var lastMode=0
    private var lastInterferenceElapsed: Double=0
    private var clearingStartIntensity: Float=1
    private struct Uniforms {
        var state=SIMD4<Float>(0,0,0,0)
        var center=SIMD4<Float>(0.5,0.5,0,0)
    }
    init() throws {
        guard let device=MTLCreateSystemDefaultDevice(),
              let url=Bundle.main.url(forResource:"adopted-surface",withExtension:"metallib",subdirectory:"MetalLibrary") else {
            throw NSError(domain:"OfflineInterference",code:1)
        }
        let library=try device.makeLibrary(URL:url)
        guard let function=library.makeFunction(name:"offline_interference") else { throw NSError(domain:"OfflineInterference",code:2) }
        pipeline=try device.makeComputePipelineState(function:function)
    }
    func update(view:ARView,mode:Int,elapsed:Double,center:SIMD2<Float>?) {
        let needed=mode==1 || (mode==2 && elapsed<3.6)
        lock.lock()
        if mode == 1 && elapsed.isFinite { lastInterferenceElapsed=max(0,elapsed) }
        if mode == 2 && lastMode != 2 {
            let progress: Float = lastMode == 1 ? Float(max(0,min(1,lastInterferenceElapsed/1.3))) : 1
            clearingStartIntensity=progress*progress*(3-2*progress)
        }
        lastMode=mode
        uniforms.state=SIMD4(Float(mode),Float(elapsed),Float(ProcessInfo.processInfo.systemUptime.truncatingRemainder(dividingBy:1000)),clearingStartIntensity)
        if let center,center.x.isFinite,center.y.isFinite {
            lastCenter=SIMD2(max(0,min(1,center.x)),max(0,min(1,center.y)))
        }
        uniforms.center=SIMD4(lastCenter.x,lastCenter.y,0,0)
        lock.unlock()
        if needed && !installed {
            installed=true
            view.renderCallbacks.postProcess={ [weak self] context in
                guard let self else { Self.copy(context);return }
                self.render(context)
            }
        } else if !needed && installed { detach(view:view) }
    }
    func resetCenter() {
        lock.lock()
        lastCenter=SIMD2(0.5,0.5)
        uniforms.center=SIMD4(0.5,0.5,0,0)
        lock.unlock()
    }
    func detach(view:ARView) { view.renderCallbacks.postProcess=nil;installed=false }
    private static func copy(_ context:ARView.PostProcessContext) {
        let encoder=context.commandBuffer.makeBlitCommandEncoder()
        encoder?.copy(from:context.sourceColorTexture,to:context.targetColorTexture)
        encoder?.endEncoding()
    }
    private func render(_ context:ARView.PostProcessContext) {
        guard let encoder=context.commandBuffer.makeComputeCommandEncoder() else { Self.copy(context);return }
        lock.lock();var values=uniforms;lock.unlock()
        encoder.setComputePipelineState(pipeline)
        encoder.setTexture(context.sourceColorTexture,index:0)
        encoder.setTexture(context.targetColorTexture,index:1)
        encoder.setBytes(&values,length:MemoryLayout<Uniforms>.stride,index:0)
        let w=pipeline.threadExecutionWidth,h=min(8,pipeline.maxTotalThreadsPerThreadgroup/w)
        encoder.dispatchThreads(MTLSize(width:context.targetColorTexture.width,height:context.targetColorTexture.height,depth:1),
                                threadsPerThreadgroup:MTLSize(width:w,height:h,depth:1))
        encoder.endEncoding()
    }
}
