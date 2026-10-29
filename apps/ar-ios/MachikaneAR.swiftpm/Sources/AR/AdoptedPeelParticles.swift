import Foundation
import RealityKit
import UIKit
import simd

/// Baked ray/mesh intersections, indexed by distance; GPU projection itself remains continuous.
/// A bounded pool follows the same per-line wipe timing as the mineral's surface shader.
enum AdoptedPeelParticles {
    private struct Sample: Decodable { let distance: Float; let points: [[Float]?] }
    private struct Layer: Decodable { let times: [Float]; let samples: [Sample] }
    private static var data: [String: Layer] = [:]
    static func makeEntity() throws -> Entity {
        if data.isEmpty {
            data = try JSONDecoder().decode([String: Layer].self,
                from: Data(contentsOf: AdoptedSurface.resource("adopted-peel-points", "json")))
        }
        let root = Entity(); root.name = "ADOPTED_PEEL_PARTICLES"; root.isEnabled = false
        let mesh = MeshResource.generateSphere(radius: 0.0012)
        let material = UnlitMaterial(color: UIColor(red: 0.72, green: 0.94, blue: 1, alpha: 1))
        for _ in 0..<64 { let p = ModelEntity(mesh: mesh, materials: [material]); p.isEnabled = false; root.addChild(p) }
        return root
    }
    static func update(root: Entity, step: Int?, fraction: Float, distance: Float) {
        guard let pool = root.findEntity(named: "ADOPTED_PEEL_PARTICLES") else { return }
        guard let step, step == 1 || step == 2, fraction > 0, fraction < 1,
              let layer = data[step == 1 ? "A" : "B"] else { pool.isEnabled = false; return }
        let d = distance.isFinite ? max(0.5,min(2.5,distance)) : 1.1
        let x = (d - 0.5) / 0.05, lo = max(0,min(40,Int(floor(x)))), hi = min(40,lo+1), blend = x-Float(lo)
        let particles = Array(pool.children); var used = 0; pool.isEnabled = true
        for (i, birth) in layer.times.enumerated() {
            let age = (fraction - birth) * 2.8
            guard age >= 0, age < 0.66, used < particles.count,
                  let a = layer.samples[lo].points[i] ?? layer.samples[hi].points[i],
                  let b = layer.samples[hi].points[i] ?? layer.samples[lo].points[i] else { continue }
            let p0 = SIMD3<Float>(a[0],a[1],a[2]), p1 = SIMD3<Float>(b[0],b[1],b[2])
            let origin = p0 + (p1-p0)*blend
            var normal = simd_normalize(origin-SIMD3<Float>(0,-0.25,0)); normal.y = max(0.2,normal.y)
            let phase = Float(i)*2.39996, scatter = SIMD3<Float>(cos(phase)*0.018,0.018,sin(phase)*0.018)
            let q = age/0.66, particle = particles[used]; used += 1
            if let model=particle as? ModelEntity {
                let f=fraction*fraction*(3-2*fraction)
                let from:SIMD3<Float>=step==1 ? SIMD3(0.39,0.88,1) : SIMD3(1,0.39,0.51)
                let to:SIMD3<Float>=step==1 ? SIMD3(1,0.39,0.51) : SIMD3(0.71,0.43,1)
                let color=from+(to-from)*f
                model.model?.materials=[UnlitMaterial(color:UIColor(red:CGFloat(color.x),green:CGFloat(color.y),blue:CGFloat(color.z),alpha:1))]
            }
            particle.isEnabled = true
            particle.position = origin + normal*(0.001+age*0.05) + scatter*q*q
            particle.scale = SIMD3<Float>(repeating: max(0.05,(1-q*q)*(0.7+Float(i%3)*0.2)))
        }
        for i in used..<particles.count { particles[i].isEnabled = false }
    }
}
