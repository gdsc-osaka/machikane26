import Foundation
import simd

/// Mesh intersections in the calibrated floor-origin projector frame.
enum OfflineProjectionGeometry {
    private struct ProjectionPoint: Decodable { let uv: [Float]; let plane: Bool }
    private struct DataSet: Decodable { let projectionPoints: [ProjectionPoint] }
    private struct MeshData: Decodable { let positions: [Float] }
    private struct Triangle {
        let a: SIMD3<Float>, e1: SIMD3<Float>, e2: SIMD3<Float>
        let low: SIMD3<Float>, high: SIMD3<Float>, center: SIMD3<Float>
    }
    private struct Node {
        let low: SIMD3<Float>, high: SIMD3<Float>
        var left: Int = -1, right: Int = -1
        var indices: [Int] = []
    }
    private static var points: [ProjectionPoint] = []
    private static var triangles: [Triangle] = []
    private static var nodes: [Node] = []
    private static var cachedDistance: Float = -.infinity
    private static var cachedPositions: [SIMD3<Float>?] = []
    private static let target = SIMD3<Float>(0,0,-0.25)
    // The identification canvas uses the same PURPLE 135° projector as Metal.
    private static let forward = SIMD3<Float>(0.5,0.5,0.707106781)
    private static let right = SIMD3<Float>(-0.707106781,0.707106781,0)

    static func initialize() -> Bool {
        if !nodes.isEmpty && !points.isEmpty { return true }
        guard let chartURL=Bundle.main.url(forResource:"offline-chart",withExtension:"json"),
              let meshURL=Bundle.main.url(forResource:"adopted-mineral-mesh",withExtension:"json"),
              let chartBytes=try? Data(contentsOf:chartURL),let meshBytes=try? Data(contentsOf:meshURL) else { return false }
        return load(chartBytes:chartBytes,meshBytes:meshBytes)
    }
    @discardableResult static func load(chartBytes: Data,meshBytes: Data) -> Bool {
        guard let chart=try? JSONDecoder().decode(DataSet.self,from:chartBytes),
              let mesh=try? JSONDecoder().decode(MeshData.self,from:meshBytes),
              chart.projectionPoints.count==242,
              chart.projectionPoints.allSatisfy({ $0.uv.count==2 && $0.uv.allSatisfy(\.isFinite) }),
              mesh.positions.count>=9,mesh.positions.count%9==0,mesh.positions.allSatisfy(\.isFinite) else { return false }
        points=chart.projectionPoints
        cachedDistance = -.infinity;cachedPositions=[];computationCount=0
        triangles=[];triangles.reserveCapacity(mesh.positions.count/9)
        for i in stride(from:0,to:mesh.positions.count,by:9) {
            let a=SIMD3<Float>(mesh.positions[i],mesh.positions[i+1],mesh.positions[i+2])
            let b=SIMD3<Float>(mesh.positions[i+3],mesh.positions[i+4],mesh.positions[i+5])
            let c=SIMD3<Float>(mesh.positions[i+6],mesh.positions[i+7],mesh.positions[i+8])
            let low=simd_min(a,simd_min(b,c)),high=simd_max(a,simd_max(b,c))
            triangles.append(Triangle(a:a,e1:b-a,e2:c-a,low:low,high:high,center:(low+high)/2))
        }
        guard !triangles.isEmpty else { return false }
        nodes=[];nodes.reserveCapacity(triangles.count/4)
        _=build(Array(triangles.indices))
        return true
    }
    private static func build(_ indices: [Int]) -> Int {
        var low=SIMD3<Float>(repeating:.infinity),high=SIMD3<Float>(repeating:-.infinity)
        for i in indices { low=simd_min(low,triangles[i].low);high=simd_max(high,triangles[i].high) }
        let index=nodes.count;nodes.append(Node(low:low,high:high))
        if indices.count<=8 { nodes[index].indices=indices;return index }
        let span=high-low,axis=span.x>=span.y && span.x>=span.z ? 0 : span.y>=span.z ? 1 : 2
        let sorted=indices.sorted { triangles[$0].center[axis] < triangles[$1].center[axis] },mid=sorted.count/2
        let left=build(Array(sorted[..<mid])),right=build(Array(sorted[mid...]))
        nodes[index].left=left;nodes[index].right=right;return index
    }
    private static func raycast(_ origin: SIMD3<Float>,_ direction: SIMD3<Float>) -> SIMD3<Float>? {
        var nearest=Float.infinity,hit:SIMD3<Float>?,stack=[0]
        while let n=stack.popLast() {
            let node=nodes[n];var near:Float=0,far=nearest,overlaps=true
            for axis in 0..<3 {
                let d=direction[axis]
                if abs(d)<1e-10 { if origin[axis]<node.low[axis] || origin[axis]>node.high[axis] { overlaps=false;break };continue }
                let a=(node.low[axis]-origin[axis])/d,b=(node.high[axis]-origin[axis])/d
                near=max(near,min(a,b));far=min(far,max(a,b))
                if near>far { overlaps=false;break }
            }
            if !overlaps { continue }
            if node.left>=0 { stack.append(node.left);stack.append(node.right);continue }
            for i in node.indices {
                let tri=triangles[i],h=simd_cross(direction,tri.e2),det=simd_dot(tri.e1,h)
                if abs(det)<1e-10 { continue }
                let inv=1/det,s=origin-tri.a,u=inv*simd_dot(s,h)
                if u<0 || u>1 { continue }
                let q=simd_cross(s,tri.e1),v=inv*simd_dot(direction,q)
                if v<0 || u+v>1 { continue }
                let t=inv*simd_dot(tri.e2,q)
                if t>1e-7 && t<nearest { nearest=t;hit=origin+direction*t }
            }
        }
        return hit
    }
    static private(set) var computationCount = 0
    static func positions(at input: Float) -> [SIMD3<Float>?] {
        guard !nodes.isEmpty && !points.isEmpty else { return [] }
        let distance=input.isFinite ? max(0.5,min(2.5,input)) : 1.1
        if abs(distance-cachedDistance)<0.0001 && cachedPositions.count==points.count { return cachedPositions }
        computationCount+=1
        let origin=forward*distance,aim=simd_normalize(origin-target),up=simd_cross(aim,right)
        cachedPositions=points.map { point in
            guard point.uv.count==2 else { return nil }
            let plane=target+right*point.uv[0]+up*point.uv[1]
            guard let p=point.plane ? plane : raycast(origin,plane-origin) else { return nil }
            return SIMD3<Float>(p.x,p.z,-p.y) // renderer Z-up -> RealityKit Y-up
        }
        cachedDistance=distance;return cachedPositions
    }
}
