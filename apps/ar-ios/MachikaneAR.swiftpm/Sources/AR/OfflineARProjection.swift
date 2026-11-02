import Foundation
import RealityKit
import ARKit
import simd

/// Projects the adopted chart from mesh intersections through the real AR camera, not a reference movie.
enum OfflineARProjection {
    static func json(view: ARView, anchor: simd_float4x4, offset: SIMD3<Float>, distance: Float, yaw: Float) -> String {
        guard OfflineProjectionGeometry.initialize(),view.bounds.width>0,view.bounds.height>0 else { return "{}" }
        let distance=distance.isFinite ? max(0.5,min(2.5,distance)) : 1.1
        guard let camera=view.session.currentFrame?.camera else { return "{}" }
        let orientation=view.window?.windowScene?.interfaceOrientation ?? .landscapeRight
        let mvp=camera.projectionMatrix(for:orientation,viewportSize:view.bounds.size,zNear:0.001,zFar:1000)
            * camera.viewMatrix(for:orientation) * anchor
        // Check camera prediction/orientation against RealityKit; fall back if this device differs.
        var useNativeProjection=false
        for sample in [SIMD3<Float>(0,-0.25,0),SIMD3<Float>(0.15,-0.25,0),SIMD3<Float>(0,-0.1,0)] {
            let q=mvp*SIMD4(sample+offset,1),world=anchor*SIMD4(sample+offset,1)
            if q.w>0,let pixel=view.project(SIMD3(world.x,world.y,world.z)) {
                let x=CGFloat(0.5+0.5*q.x/q.w)*view.bounds.width,y=CGFloat(0.5-0.5*q.y/q.w)*view.bounds.height
                if hypot(x-pixel.x,y-pixel.y)>2 { useNativeProjection=true }
            }
        }
        func project(_ p: SIMD3<Float>) -> Any {
            let q=mvp*SIMD4(p+offset,1)
            guard q.w>0,q.x.isFinite,q.y.isFinite else { return NSNull() }
            if useNativeProjection {
                let world=anchor*SIMD4(p+offset,1)
                guard let pixel=view.project(SIMD3(world.x,world.y,world.z)),pixel.x.isFinite,pixel.y.isFinite else { return NSNull() }
                return [Double(pixel.x/view.bounds.width),Double(pixel.y/view.bounds.height)]
            }
            return [Double(0.5+0.5*q.x/q.w),Double(0.5-0.5*q.y/q.w)]
        }
        let projected:[Any]=OfflineProjectionGeometry.positions(at:distance).map { p in guard let p else { return NSNull() };return project(p) }
        let object:[String:Any] = ["points":projected]
        guard let data=try? JSONSerialization.data(withJSONObject:object),let text=String(data:data,encoding:.utf8) else { return "{}" }
        return text
    }
}

enum OfflineCompass {
    /// Two small breaks in the floor-plane aperture, with sparse RGB fragments
    /// at their ends. The meshes are built once, never during camera frames.
    static func makeInterruptedRing() -> Entity {
        let root = Entity(); root.name = "OFFLINE_INTERRUPTED_RING"; root.isEnabled = false
        func mesh(_ name: String, segments: [Int], radius: Float, width: Float, angleOffset: Float = 0) -> MeshResource? {
            var positions: [SIMD3<Float>] = [], indices: [UInt32] = []
            for degree in segments {
                let base = UInt32(positions.count)
                for d in [Float(degree), Float(degree + 1)] {
                    let a = d * .pi / 180 + angleOffset
                    for r in [radius, radius + width] {
                        positions.append(SIMD3(sin(a)*r, 0.0025, cos(a)*r))
                    }
                }
                indices += [base, base+1, base+2, base+1, base+3, base+2]
            }
            var descriptor = MeshDescriptor(name: name)
            descriptor.positions = MeshBuffers.Positions(positions)
            descriptor.normals = MeshBuffers.Normals(positions.map { _ in SIMD3<Float>(0,1,0) })
            descriptor.primitives = .triangles(indices)
            return try? MeshResource.generate(from: [descriptor])
        }
        let body = (0..<360).filter { !(26..<38).contains($0) && !(186..<202).contains($0) }
        if let ring = mesh("interrupted-ring", segments: body, radius: 0.400, width: 0.015) {
            root.addChild(ModelEntity(mesh: ring, materials: [UnlitMaterial(color: UIColor.cyan.withAlphaComponent(0.4))]))
        }
        // Short broken flecks stay near the four gap endpoints, not across the entire screen.
        let fragments = [21,23,25,38,40,42,181,183,185,202,204,206]
        let colours: [(String, UIColor, Float, Float)] = [
            ("OFFLINE_GLITCH_CYAN", UIColor(red:0.15,green:0.95,blue:1,alpha:0.85), 0.000, 0.000),
            ("OFFLINE_GLITCH_RED", UIColor(red:1,green:0.20,blue:0.38,alpha:0.70), -0.0025, -0.007),
            ("OFFLINE_GLITCH_BLUE", UIColor(red:0.20,green:0.45,blue:1,alpha:0.80), 0.0025, 0.007)
        ]
        for (name, colour, radialOffset, angleOffset) in colours {
            guard let shape = mesh(name, segments: fragments, radius: 0.400 + radialOffset,
                                   width: 0.004, angleOffset: angleOffset) else { continue }
            let model = ModelEntity(mesh: shape, materials: [UnlitMaterial(color: colour)])
            model.name = name
            root.addChild(model)
        }
        return root
    }

    static func makeEntity() -> Entity {
        let root=Entity();root.name="OFFLINE_COMPASS"
        // Three batched tick meshes instead of 72 independent draw entities/materials.
        for kind in 0..<3 {
            var positions:[SIMD3<Float>]=[],indices:[UInt32]=[]
            for index in 0..<72 {
                let degrees=index*5,major=degrees%45==0,medium=degrees%15==0
                guard (major ? 2 : medium ? 1 : 0) == kind else { continue }
                let length:Float=major ? 0.026 : medium ? 0.015 : 0.006
                let width:Float=major ? 0.0035 : medium ? 0.0025 : 0.0015
                let angle=Float(degrees) * .pi/180,base=UInt32(positions.count)
                for (r,t) in [(Float(0.417),-width/2),(Float(0.417),width/2),(0.417+length,-width/2),(0.417+length,width/2)] {
                    positions.append(SIMD3(sin(angle)*r+cos(angle)*t,0.003,cos(angle)*r-sin(angle)*t))
                }
                indices += [base,base+2,base+1,base+1,base+2,base+3]
            }
            var descriptor=MeshDescriptor(name:"offline-ticks-\(kind)")
            descriptor.positions=MeshBuffers.Positions(positions)
            descriptor.normals=MeshBuffers.Normals(positions.map{_ in SIMD3<Float>(0,1,0)})
            descriptor.primitives = .triangles(indices)
            if let mesh=try? MeshResource.generate(from:[descriptor]) {
                let alpha:CGFloat=kind==2 ? 0.9 : kind==1 ? 0.65 : 0.35
                root.addChild(ModelEntity(mesh:mesh,materials:[UnlitMaterial(color:UIColor.cyan.withAlphaComponent(alpha))]))
            }
        }
        let pointer=ModelEntity(mesh:.generateBox(size:SIMD3<Float>(0.007,0.001,0.045)),materials:[UnlitMaterial(color:UIColor(white:1,alpha:0.95))])
        pointer.name="OFFLINE_YAW_POINTER";root.addChild(pointer)
        var positions:[SIMD3<Float>]=[],indices:[UInt32]=[]
        for i in 0...96 { let a=Float(i)*2 * .pi/96;for r in [Float(0.398),Float(0.400)] { positions.append(SIMD3(sin(a)*r,0,cos(a)*r)) } }
        for i in 0..<96 { let a=UInt32(i*2);indices += [a,a+1,a+2,a+1,a+3,a+2] }
        var descriptor=MeshDescriptor(name:"offline-opening-scan")
        descriptor.positions=MeshBuffers.Positions(positions);descriptor.normals=MeshBuffers.Normals(positions.map{_ in SIMD3<Float>(0,1,0)});descriptor.primitives = .triangles(indices)
        if let mesh=try? MeshResource.generate(from:[descriptor]) {
            let scan=ModelEntity(mesh:mesh,materials:[UnlitMaterial(color:UIColor.cyan)])
            scan.name="OFFLINE_OPENING_SCAN";scan.isEnabled=false;root.addChild(scan)
        }
        for i in 0..<4 {
            let a=Float(i) * .pi/2
            let guide=ModelEntity(mesh:.generateBox(size:SIMD3<Float>(0.001,1,0.001)),materials:[UnlitMaterial(color:UIColor.cyan.withAlphaComponent(0.3))])
            guide.name="OFFLINE_DEPTH_GUIDE_\(i)";guide.position=SIMD3(sin(a)*0.398,0,cos(a)*0.398)
            guide.isEnabled=false;root.addChild(guide)
        }
        return root
    }
    static func update(root: Entity, tracking: GameState) {
        guard let compass=root.findEntity(named:"OFFLINE_COMPASS"),let pointer=compass.findEntity(named:"OFFLINE_YAW_POINTER") else { return }
        let valid=tracking.isTrackingNormal && tracking.isObservationPoseValid
        let sample = tracking.offlineVisual
        let interrupted = sample.mode == 1 || (sample.mode == 2 && sample.elapsed < 3.6)
        // Keep the world-anchored compass and replace only its aperture outline.
        root.findEntity(named:"SCAN_APERTURE_BORDER")?.isEnabled = !interrupted
        if let broken = root.findEntity(named:"OFFLINE_INTERRUPTED_RING") {
            broken.isEnabled = interrupted
            if interrupted {
                // Phase-shift the prebuilt colour fragments; the main ring does not blink.
                let frame = Int(ProcessInfo.processInfo.systemUptime * 8)
                broken.findEntity(named:"OFFLINE_GLITCH_RED")?.isEnabled = frame % 5 != 0
                broken.findEntity(named:"OFFLINE_GLITCH_BLUE")?.isEnabled = frame % 7 != 1
                broken.findEntity(named:"OFFLINE_GLITCH_CYAN")?.isEnabled = frame % 9 != 2
            }
        }
        pointer.isEnabled=valid
        if valid {
            let a=tracking.relativeYawDegrees * .pi/180
            pointer.position=SIMD3(sin(a)*0.433,0.004,cos(a)*0.433)
            pointer.orientation=simd_quatf(angle:a,axis:SIMD3(0,1,0))
        }
        let dim=tracking.offlineVisual.mode>=4 || tracking.productionFilterPass != nil || tracking.productionPeelingStep != nil
        compass.isEnabled = valid && !dim
        if let scan=compass.findEntity(named:"OFFLINE_OPENING_SCAN") {
            let t=tracking.productionOpeningSeconds
            scan.isEnabled = !interrupted && t>=0.7 && t<3.5
            let p=Float(max(0,min(1,(t-0.7)/2.8))),q=p*p*(3-2*p)
            scan.position.y = -0.4*q
            for i in 0..<4 { if let guide=compass.findEntity(named:"OFFLINE_DEPTH_GUIDE_\(i)") {
                guide.isEnabled=scan.isEnabled;guide.position.y = -0.2*q;guide.scale.y=max(0.001,0.4*q)
            } }
        }
    }
}
