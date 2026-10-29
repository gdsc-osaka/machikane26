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
        let needed=mode==1 || (mode==2 && elapsed<3.55)
        lock.lock()
        uniforms.state=SIMD4(Float(mode),Float(elapsed),Float(ProcessInfo.processInfo.systemUptime.truncatingRemainder(dividingBy:1000)),0)
        let p=center ?? SIMD2(0.5,0.5)
        uniforms.center=SIMD4(p.x,p.y,0,0)
        lock.unlock()
        if needed && !installed {
            installed=true
            view.renderCallbacks.postProcess={ [weak self] context in
                guard let self else { Self.copy(context);return }
                self.render(context)
            }
        } else if !needed && installed { detach(view:view) }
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
