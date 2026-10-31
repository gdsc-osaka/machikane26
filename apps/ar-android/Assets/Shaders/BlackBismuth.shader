Shader "Machikane/BlackBismuth"
{
    Properties
    {
        _BaseMap ("Base Color Map", 2D) = "white" {}
        _NoiseAmount ("Interference Noise Amount", Range(0, 1)) = 0.0
        [KeywordEnum(None, Blue, Red, Purple)] _FilterMode ("Filter Mode", Float) = 0
        _FilterBlend ("Filter Blend", Range(0, 1)) = 1.0
        _PeelA ("Peel A Progress", Range(0, 1)) = 0.0
        _PeelB ("Peel B Progress", Range(0, 1)) = 0.0
        _PeelGlow ("Peel Glow", Float) = 0.0
        _SubstanceProjectorDistance ("Projector Distance (m)", Float) = 1.1
        _YawA ("Projector Yaw A (deg)", Float) = 90.0
        _YawB ("Projector Yaw B (deg)", Float) = 135.0
        _YawC ("Projector Yaw C (deg)", Float) = 210.0
        _ElevationDeg ("Projector Elevation (deg)", Float) = 45.0
        _ConstellationEmission ("Constellation Emission", Range(0, 1)) = 0.0
        _SmallPuzzleGlow ("Small Puzzle Red Glow", Range(0, 1)) = 0.0
        _Step3Progress ("Step 3 Reveal Progress (65-100%)", Range(0, 1)) = 0.0
        _ScreenCenterUV ("Screen Center UV", Vector) = (0.5, 0.5, 0, 0)
        _ScreenColorRadius ("Screen Color Radius", Float) = 2.0
        _StopWaveAbsorption ("Stop Wave Beam Absorption", Range(0, 1)) = 0.0
        _StabilizedProgress ("Stabilized / Purified Progress", Range(0, 1)) = 0.0
        _OfflineMode ("Offline Visual Mode", Float) = 0.0
        _EffectTime ("Offline Effect Time", Float) = 0.0
        _HotGlow ("Small Puzzle Hot Glow (RED 210)", Range(0, 1)) = 0.0
    }

    SubShader
    {
        Tags 
        { 
            "RenderType" = "Opaque" 
            "RenderPipeline" = "UniversalPipeline" 
            "Queue" = "Geometry"
        }

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Cull Off // 両面描画

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            struct Attributes
            {
                float4 positionOS   : POSITION;
                float3 normalOS     : NORMAL;
                float2 uv           : TEXCOORD0;
                float4 color        : COLOR;     // barycentric (x, y, z)
                float4 uv2          : TEXCOORD1; // edgeAltitudes (x, y, z)
                float4 uv3          : TEXCOORD2; // edgeMasks (x, y, z)
            };

            struct Varyings
            {
                float4 positionCS   : SV_POSITION;
                float3 positionWS   : TEXCOORD0;
                float3 normalWS     : TEXCOORD1;
                float2 uv           : TEXCOORD3;
                float3 barycentric  : TEXCOORD4;
                float3 edgeAltitudes: TEXCOORD5;
                float3 edgeMasks    : TEXCOORD6;
                float3 objectPos    : TEXCOORD7;
                float4 screenPos    : TEXCOORD8;
            };

            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);

            CBUFFER_START(UnityPerMaterial)
                float _NoiseAmount;
                float _FilterMode;
                float _FilterBlend;
                float _PeelA;
                float _PeelB;
                float _PeelGlow;
                float _SubstanceProjectorDistance;
                float _YawA;
                float _YawB;
                float _YawC;
                float _ElevationDeg;
                float _ConstellationEmission;
                float _SmallPuzzleGlow;
                float _Step3Progress;
                float4 _ScreenCenterUV;
                float _ScreenColorRadius;
                float _StopWaveAbsorption;
                float _StabilizedProgress;
                float _OfflineMode;
                float _EffectTime;
                float _HotGlow;
            CBUFFER_END

            // --- 幾何計算ヘルパー ---
            float segmentDistance(float2 p, float2 a, float2 b)
            {
                float2 d = b - a;
                return length(p - a - clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0) * d);
            }

            float arcDistance(float2 p, float2 center, float radius, float lo, float hi)
            {
                float2 q = p - center;
                float a = atan2(q.y, q.x);
                if (a < lo) a += 6.283185307;
                return length(q - radius * float2(cos(clamp(a, lo, hi)), sin(clamp(a, lo, hi))));
            }

            float wipe(float along, float peel, float index, float count)
            {
                if (peel <= 0.0) return 1.0;
                if (peel >= 1.0) return 0.0;
                float local = peel * count - index;
                if (local <= 0.0) return 1.0;
                if (local >= 1.0) return 0.0;
                return 1.0 - smoothstep(along - 0.08, along + 0.08, local);
            }

            float peelFront(float along, float peel, float index, float count)
            {
                if (peel <= 0.0 || peel >= 1.0) return 0.0;
                return exp(-pow((peel * count - index - along) / 0.09, 2.0)) * wipe(along, peel, index, count);
            }

            // プロジェクター基底計算
            void getProjectorFrame(float yawDeg, float elevationDeg, out float3 right, out float3 up, out float3 forward)
            {
                float y = yawDeg * 0.0174532925;
                float e = elevationDeg * 0.0174532925;
                // Unity座標系: X=右, Y=上, Z=奥
                right = float3(cos(y), 0, -sin(y));
                up = float3(-sin(y) * sin(e), cos(e), -cos(y) * sin(e));
                forward = float3(sin(y) * cos(e), sin(e), cos(y) * cos(e));
            }

            float2 projectPoint(float3 objPos, float3 right, float3 up, float3 forward, float distance)
            {
                float3 target = float3(0.0, -0.25, 0.0);
                // Same floor-origin re-aim as the accepted iOS project_uv (native Y is up).
                float3 eye = forward * distance + float3(0.0, 0.25, 0.0);
                float actualDistance = length(eye);
                float3 aim = eye / actualDistance;
                float3 vertical = cross(aim, right);
                float3 r = objPos - target;
                float denom = max(0.001, actualDistance - dot(r, aim));
                return float2(dot(r, right), dot(r, vertical)) * actualDistance / denom;
            }

            // Pattern A (青)
            float evaluatePatternA(float2 uv, float peel, out float frontGlow)
            {
                float val = 0.0;
                float glow = 0.0;
                float count = 11.0; // 6 points + 3 lines + 2 arcs

                // Lines
                float2 lA1 = float2(-0.119, -0.031), lB1 = float2(0.091, 0.052);
                float u1 = clamp(dot(uv - lA1, lB1 - lA1) / dot(lB1 - lA1, lB1 - lA1), 0.0, 1.0);
                val = max(val, (1.0 - smoothstep(0.00025, 0.00065, segmentDistance(uv, lA1, lB1))) * wipe(u1, peel, 0.0, count));
                glow = max(glow, peelFront(u1, peel, 0.0, count));

                float2 lA2 = float2(-0.068, -0.088), lB2 = float2(0.034, 0.094);
                float u2 = clamp(dot(uv - lA2, lB2 - lA2) / dot(lB2 - lA2, lB2 - lA2), 0.0, 1.0);
                val = max(val, (1.0 - smoothstep(0.00025, 0.00065, segmentDistance(uv, lA2, lB2))) * wipe(u2, peel, 1.0, count));
                glow = max(glow, peelFront(u2, peel, 1.0, count));

                float2 lA3 = float2(-0.104, 0.078), lB3 = float2(0.108, -0.048);
                float u3 = clamp(dot(uv - lA3, lB3 - lA3) / dot(lB3 - lA3, lB3 - lA3), 0.0, 1.0);
                val = max(val, (1.0 - smoothstep(0.00025, 0.00065, segmentDistance(uv, lA3, lB3))) * wipe(u3, peel, 2.0, count));
                glow = max(glow, peelFront(u3, peel, 2.0, count));

                // Arcs
                float2 c1 = float2(-0.012, 0.006);
                float q1A = atan2(uv.y - c1.y, uv.x - c1.x);
                if (q1A < -0.55) q1A += 6.283185307;
                float ua1 = clamp((q1A - (-0.55)) / (2.5 - (-0.55)), 0.0, 1.0);
                val = max(val, (1.0 - smoothstep(0.00025, 0.00065, arcDistance(uv, c1, 0.073, -0.55, 2.5))) * wipe(ua1, peel, 3.0, count));
                glow = max(glow, peelFront(ua1, peel, 3.0, count));

                float2 c2 = float2(-0.012, 0.006);
                float q2A = atan2(uv.y - c2.y, uv.x - c2.x);
                if (q2A < 2.95) q2A += 6.283185307;
                float ua2 = clamp((q2A - 2.95) / (5.183185 - 2.95), 0.0, 1.0);
                val = max(val, (1.0 - smoothstep(0.00025, 0.00065, arcDistance(uv, c2, 0.119, 2.95, 5.183185))) * wipe(ua2, peel, 4.0, count));
                glow = max(glow, peelFront(ua2, peel, 4.0, count));

                // Points
                float2 pts[6] = { float2(-0.083,-0.059), float2(-0.071,0.052), float2(0.045,0.051), float2(0.061,-0.052), float2(-0.025,0.078), float2(0.009,-0.064) };
                for (int pi = 0; pi < 6; pi++)
                {
                    val = max(val, (1.0 - smoothstep(0.00095, 0.0016, length(uv - pts[pi]))) * wipe(0.5, peel, 5.0 + pi, count));
                }

                frontGlow = glow;
                return val;
            }

            // Pattern B (赤)
            float evaluatePatternB(float2 uv, float peel, out float frontGlow)
            {
                float val = 0.0;
                float glow = 0.0;
                float count = 12.0; // 6 lines + 6 points

                float2 lines[12] = {
                    float2(-0.124, 0.005), float2(-0.054, -0.062),
                    float2(-0.054, -0.062), float2(0.018, 0.063),
                    float2(0.018, 0.063), float2(0.104, 0.018),
                    float2(-0.112, -0.065), float2(0.008, 0.079),
                    float2(0.008, 0.079), float2(0.092, -0.071),
                    float2(-0.104, 0.029), float2(0.109, -0.017)
                };

                for (int li = 0; li < 6; li++)
                {
                    float2 a = lines[li * 2];
                    float2 b = lines[li * 2 + 1];
                    float u = clamp(dot(uv - a, b - a) / dot(b - a, b - a), 0.0, 1.0);
                    val = max(val, (1.0 - smoothstep(0.00025, 0.00065, segmentDistance(uv, a, b))) * wipe(u, peel, (float)li, count));
                    glow = max(glow, peelFront(u, peel, (float)li, count));
                }

                float2 pts[6] = { float2(-0.096,0.029), float2(-0.054,-0.062), float2(0.018,0.063), float2(0.086,0.027), float2(0.067,-0.026), float2(-0.006,0.014) };
                for (int pi = 0; pi < 6; pi++)
                {
                    val = max(val, (1.0 - smoothstep(0.00095, 0.0016, length(uv - pts[pi]))) * wipe(0.5, peel, 6.0 + pi, count));
                }

                frontGlow = glow;
                return val;
            }

            // Pattern C (ケンタウルス座 / 紫)
            float evaluatePatternC(float2 uv, out float starCore, out float starFlare)
            {
                float lineVal = 0.0;
                float pointVal = 0.0;
                starFlare = 0.0;

                // 17 Centaurus stars coordinates
                float2 stars[17] = {
                    float2(-0.09156, -0.07524), float2(-0.05191, -0.07212), float2(-0.02540, -0.02547), float2(-0.04274, 0.01625),
                    float2(-0.04622, 0.03304), float2(-0.03730, 0.04870), float2(-0.01633, 0.05260), float2(0.00388, 0.03478),
                    float2(0.01955, 0.00965), float2(0.04012, -0.01322), float2(0.06945, -0.03541), float2(0.09120, -0.06201),
                    float2(0.08201, 0.01250), float2(0.05210, 0.04820), float2(0.02110, 0.07540), float2(-0.01020, 0.08210),
                    float2(0.03150, -0.05510)
                };

                // 主要接続エッジ
                int edges[32] = {
                    0, 1,  1, 2,  2, 3,  3, 4,  4, 5,  5, 6,  6, 7,  7, 8,
                    8, 9,  9, 10, 10, 11, 8, 12, 12, 13, 13, 14, 14, 15, 9, 16
                };

                for (int ei = 0; ei < 16; ei++)
                {
                    float2 a = stars[edges[ei * 2]];
                    float2 b = stars[edges[ei * 2 + 1]];
                    float d = segmentDistance(uv, a, b);
                    lineVal = max(lineVal, 1.0 - smoothstep(0.00022, 0.00075, d));
                }

                for (int si = 0; si < 17; si++)
                {
                    float2 q = uv - stars[si];
                    float d = length(q);
                    if (_OfflineMode > 5.5 && _OfflineMode < 6.5)
                    {
                        float rays = exp(-abs(q.x) / 0.009 - abs(q.y) / 0.00024) +
                                     exp(-abs(q.y) / 0.005 - abs(q.x) / 0.00024);
                        starFlare = max(starFlare, rays);
                    }
                    pointVal = max(pointVal, (1.0 - smoothstep(0.0006, 0.0014, d)) + 0.3 * (1.0 - smoothstep(0.0014, 0.003, d)));
                }

                starCore = pointVal;
                return max(lineVal, pointVal);
            }

            Varyings vert(Attributes input)
            {
                Varyings output;

                float3 posOS = input.positionOS.xyz;

                // 干渉ノイズ妨害中の激しい頂点歪み
                if (_NoiseAmount > 0.001)
                {
                    float noiseDistort = sin(posOS.y * 45.0 + _Time.y * 30.0) * cos(posOS.x * 35.0 + _Time.y * 25.0);
                    posOS += input.normalOS * noiseDistort * _NoiseAmount * 0.018;
                }

                VertexPositionInputs positionInputs = GetVertexPositionInputs(posOS);
                VertexNormalInputs normalInputs = GetVertexNormalInputs(input.normalOS);

                output.positionCS = positionInputs.positionCS;
                output.positionWS = positionInputs.positionWS;
                output.normalWS = normalInputs.normalWS;
                output.uv = input.uv;
                output.barycentric = input.color.rgb;
                output.edgeAltitudes = input.uv2.xyz;
                output.edgeMasks = input.uv3.xyz;
                output.objectPos = posOS;
                output.screenPos = ComputeScreenPos(output.positionCS);

                return output;
            }

            float4 frag(Varyings input) : SV_Target
            {
                float3 N = normalize(input.normalWS);
                float3 V = normalize(_WorldSpaceCameraPos - input.positionWS);
                float3 L = normalize(float3(0.35, 0.75, 0.65));

                float NdotL = max(dot(N, L), 0.0);
                float facing = abs(dot(N, V));

                // 1. 暗色金属ベース (#05070D: 0.0196, 0.0275, 0.0510)
                float3 blackBase = float3(0.0196, 0.0275, 0.0510);

                // 床下空洞の深さ減光 (Unity Y: -0.45m 〜 -0.05m)
                float depthFade = clamp((input.objectPos.y + 0.45) / 0.40, 0.0, 1.0);
                float cavity = 0.25 + 0.75 * depthFade;

                // Diffuse
                float3 diffColor = blackBase * (0.50 + 0.65 * NdotL * cavity);

                // Cold steel specular
                float3 H = normalize(L + V);
                float NdotH = max(dot(N, H), 0.0);
                float specSharp = pow(NdotH, 64.0);
                float specBroad = pow(NdotH, 16.0);
                float3 coldSpec = float3(0.70, 0.85, 0.95) * (specSharp * 0.75 + specBroad * 0.15) * cavity;

                // Clearcoat (Fresnel 指数 3.5)
                float fresnel = pow(1.0 - facing, 3.5);
                float3 clearcoat = float3(0.12, 0.22, 0.35) * fresnel;

                // 2. 物理幅エッジ線 ＆ 薄膜酸化干渉 (Oxide Film)
                float3 worldDistance = lerp(float3(1000.0, 1000.0, 1000.0), input.barycentric * input.edgeAltitudes, input.edgeMasks);
                float edgeDistance = min(worldDistance.x, min(worldDistance.y, worldDistance.z));
                float aa = clamp(fwidth(edgeDistance), 0.000045, 0.0003);
                float film = 1.0 - smoothstep(0.00075 - aa, 0.00075 + aa, edgeDistance);
                float innerBand = exp(-pow((edgeDistance - 0.0016) / max(0.00022, aa), 2.0)) * 0.22;

                float facingPhase = dot(N, float3(1.31, 2.59, 1.43)) + dot(V, float3(2.3, 1.4, 1.8));
                float interference = 0.5 + 0.5 * sin(facingPhase + edgeDistance * 1550.0);

                // シアン・マゼンタ・紫の3色のみに制限
                float3 violet = float3(0.34, 0.08, 0.72);
                float3 magenta = float3(0.84, 0.12, 0.52);
                float3 cyan = float3(0.0, 0.72, 0.88);
                float3 oxide = interference < 0.5 ? lerp(violet, magenta, interference * 2.0) : lerp(magenta, cyan, (interference - 0.5) * 2.0);

                float grazing = smoothstep(0.08, 0.88, 1.0 - facing);
                float3 softReflection = float3(0.012, 0.020, 0.035) * (0.3 + 0.7 * abs(dot(N, normalize(float3(-0.6, 0.8, -0.2)))));

                float3 surface = diffColor + coldSpec + clearcoat + softReflection;
                surface += oxide * (film * 0.56 + innerBand) * (0.40 + 0.60 * grazing);

                // 3. アナモルフォーシス投影パターン
                float3 rA, uA, fA;
                getProjectorFrame(_YawA, _ElevationDeg, rA, uA, fA);
                float2 uvA = projectPoint(input.objectPos, rA, uA, fA, _SubstanceProjectorDistance);
                float frontGlowA;
                float patternValA = evaluatePatternA(uvA, _PeelA, frontGlowA);

                float3 rB, uB, fB;
                getProjectorFrame(_YawB, _ElevationDeg, rB, uB, fB);
                float2 uvB = projectPoint(input.objectPos, rB, uB, fB, _SubstanceProjectorDistance);
                float frontGlowB;
                float patternValB = evaluatePatternB(uvB, _PeelB, frontGlowB);

                float3 rC, uC, fC;
                getProjectorFrame(_YawC, _ElevationDeg, rC, uC, fC);
                float2 uvC = projectPoint(input.objectPos, rC, uC, fC, _SubstanceProjectorDistance);
                float starCoreC = 0.0, starFlareC = 0.0, patternValC = 0.0;
                // Mode 5 is the HUD handover: stop the expensive star graph behind it.
                if ((_OfflineMode < 4.5 || _OfflineMode > 5.5 || _ConstellationEmission > 0.001) &&
                    (_FilterMode > 2.5 || _ConstellationEmission > 0.001 || _HotGlow > 0.001 || _Step3Progress > 0.001))
                    patternValC = evaluatePatternC(uvC, starCoreC, starFlareC);

                // フィルターごとの表示制御 (0:None, 1:Blue, 2:Red, 3:Purple)
                float3 projEmission = float3(0, 0, 0);

                if (_FilterMode > 0.5 && _FilterMode < 1.5) // Blue
                {
                    float3 blueGlow = float3(0.1, 0.6, 1.0) * patternValA;
                    float3 wipeGlow = float3(1.0, 1.0, 1.0) * frontGlowA * _PeelGlow * 2.5;
                    projEmission += (blueGlow + wipeGlow) * _FilterBlend;
                }
                else if (_FilterMode > 1.5 && _FilterMode < 2.5) // Red
                {
                    float3 redGlow = float3(1.0, 0.2, 0.3) * patternValB;
                    float3 wipeGlow = float3(1.0, 1.0, 1.0) * frontGlowB * _PeelGlow * 2.5;
                    projEmission += (redGlow + wipeGlow) * _FilterBlend;
                }
                else if (_FilterMode > 2.5) // Purple (ケンタウルス座)
                {
                    float3 purpleGlow = float3(0.7, 0.2, 1.0) * patternValC;
                    float3 coreGlow = float3(1.0, 0.8, 1.0) * starCoreC * 1.5;
                    projEmission += (purpleGlow + coreGlow) * _FilterBlend;
                }

                // スクリーン空間同心円着色マスク (PR #35: 画面上の物体中心を起点に展開)
                float2 screenUV = input.screenPos.xy / max(input.screenPos.w, 0.0001);
                float distFromCenter = length(screenUV - _ScreenCenterUV.xy);
                float screenColorMask = smoothstep(_ScreenColorRadius, max(0.0, _ScreenColorRadius - 0.20), distFromCenter);
                float chartFade = (_OfflineMode > 4.5 && _OfflineMode < 5.5) ? _ConstellationEmission : 1.0;
                projEmission *= screenColorMask * chartFade;

                // 星座同定エフェクト (E26〜E28 / _OfflineMode = 4)
                if (_ConstellationEmission > 0.001)
                {
                    float emissiveMult = _ConstellationEmission;
                    projEmission += float3(0.8, 0.4, 1.0) * patternValC * emissiveMult * 3.0;
                }

                surface += projEmission;

                // 4. 小謎正解方向（Yaw 210°付近・仰角不問）の赤強発光演出 (PR #35 / _HotGlow)
                float totalHotGlow = max(_SmallPuzzleGlow, _HotGlow);
                if (totalHotGlow > 0.001)
                {
                    float reflected = abs(dot(N, normalize(float3(0.35, 0.75, 0.65))));
                    float pulse = 1.0 + 0.08 * sin(_Time.y * 3.5);
                    float3 redEmission = float3(0.72, 0.24, 0.16) * totalHotGlow * 0.70 * facing * pulse * (0.85 + 0.35 * reflected);
                    float3 redCore = float3(1.0, 0.35, 0.2) * totalHotGlow * 1.5 * pow(facing, 2.0);
                    // The clue is the three-layer engraving, not a uniformly lit red mesh.
                    float engraving = max(patternValA, max(patternValB, patternValC));
                    float3 incandescentCore = float3(1.0, 0.76, 0.56) * engraving * totalHotGlow * 5.0;
                    surface += redEmission * 0.22 + redCore * engraving + incandescentCore;
                }

                // 干渉解除直後の共鳴パルス演出 (_OfflineMode = 3, 6.5s タイムライン)
                if (_OfflineMode > 2.5 && _OfflineMode < 3.5)
                {
                    float resPulse = 0.0;
                    float starts[2] = { 2.0, 4.5 };
                    for (int ri = 0; ri < 2; ri++)
                    {
                        float rp = (_EffectTime - starts[ri]) / 1.9;
                        if (rp > 0.0 && rp < 1.0)
                        {
                            resPulse += sin(3.14159265 * rp) * sin(3.14159265 * rp);
                        }
                    }
                    surface += float3(0.2, 0.6, 1.0) * resPulse * facing * 1.5;
                }

                // 5. Step 3 (65〜100%) の結晶内光散乱および星座線パルス伝播演出 (PR #35 / _OfflineMode = 6)
                float effectiveStep3 = (_OfflineMode > 5.5 && _OfflineMode < 6.5) ? _Step3Progress : 0.0;
                if (effectiveStep3 > 0.001)
                {
                    float pulseTime = _EffectTime * 1.8;
                    float waveFront = frac(pulseTime * 0.45);
                    float waveDist = abs(uvC.y - lerp(-0.09, 0.09, waveFront));
                    float transmission = exp(-pow(waveDist / 0.022, 2.0)) * patternValC;

                    float internalScatter = exp(-pow((length(input.objectPos - float3(0, -0.25, 0)) - 0.15) / 0.08, 2.0)) * 0.25;

                    float3 pulseColor = float3(0.16, 0.75, 1.0) * transmission * effectiveStep3 * 2.5;
                    float3 scatterColor = float3(0.35, 0.18, 0.55) * internalScatter * effectiveStep3;
                    // Traveling ignition and a short diffraction flash, rather than static LED dots.
                    float starIgnition = smoothstep(0.0, 0.06, effectiveStep3 - saturate((uvC.y + 0.085) / 0.17) * 0.78);
                    float flash = exp(-pow((effectiveStep3 - 0.84) / 0.055, 2.0));
                    float3 starFlash = float3(0.78, 0.94, 1.0) * (starCoreC * (2.5 * starIgnition + 7.0 * flash) + starFlareC * flash * 3.0);
                    surface += (pulseColor + scatterColor) * (0.35 + 0.65 * facing) + starFlash;
                }

                // 6. 干渉ノイズ画面グリッチ (E11)
                if (_NoiseAmount > 0.001)
                {
                    float glitchStripe = step(0.65, sin(input.positionWS.y * 60.0 + _Time.y * 40.0));
                    surface = lerp(surface, float3(1.0, 0.1, 0.2) * (surface.r + 0.5), glitchStripe * _NoiseAmount);
                }

                // 7. 停止波ビーム吸収・励起リアクション (5.0s〜15.0s)
                if (_StopWaveAbsorption > 0.001)
                {
                    float beamPulse = 1.0 + 0.25 * sin(_Time.y * 25.0);
                    float3 beamImpactColor = float3(1.0, 0.1, 0.6) * 2.5 * beamPulse;
                    float3 beamCoreWhite = float3(1.0, 0.9, 1.0) * pow(facing, 2.0) * 1.5;
                    surface += (beamImpactColor + beamCoreWhite) * _StopWaveAbsorption * (oxide * 2.0 + 0.3);
                }

                // 8. E39 鎮静化・白色化（Purified / Stabilized）演出
                if (_StabilizedProgress > 0.001)
                {
                    float3 pureWhite = float3(0.95, 0.98, 1.00);
                    float3 stableCyanGlow = float3(0.4, 0.9, 1.0) * 0.5 * (1.0 + 0.15 * sin(_Time.y * 2.0));
                    float3 whiteSurface = pureWhite * (0.6 + 0.5 * NdotL) + coldSpec * 2.0 + stableCyanGlow * facing;
                    surface = lerp(surface, whiteSurface, _StabilizedProgress);

                    float3 stableAura = float3(0.6, 0.95, 1.0) * 0.4 * pow(1.0 - facing, 2.0) * _StabilizedProgress;
                    surface += stableAura;
                }

                return float4(surface, 1.0);
            }
            ENDHLSL
        }
    }
    FallBack "Hidden/Universal Render Pipeline/FallbackError"
}
