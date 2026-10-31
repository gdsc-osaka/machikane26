Shader "Machikane/InterferencePostProcess"
{
    Properties
    {
        _MainTex ("Main Texture", 2D) = "white" {}
        _Mode ("Mode (0:Off, 1:Interference, 2:Clearing)", Float) = 0.0
        _Elapsed ("Elapsed Time", Float) = 0.0
        _Center ("Center Position (UV)", Vector) = (0.5, 0.5, 0, 0)
        _Intensity ("Overall Intensity", Range(0, 1)) = 1.0
    }

    SubShader
    {
        Tags 
        { 
            "RenderType" = "Transparent" 
            "Queue" = "Overlay+100" 
            "IgnoreProjector" = "True"
        }

        Pass
        {
            ZWrite Off
            ZTest Always
            Cull Off
            Blend SrcAlpha OneMinusSrcAlpha

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareOpaqueTexture.hlsl"

            struct Attributes
            {
                float4 positionOS : POSITION;
                float2 uv : TEXCOORD0;
                float4 color : COLOR;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                float4 color : COLOR;
            };

            TEXTURE2D(_MainTex);
            SAMPLER(sampler_MainTex);

            CBUFFER_START(UnityPerMaterial)
                float _Mode;
                float _Elapsed;
                float4 _Center;
                float _Intensity;
            CBUFFER_END

            float opticalHash(float2 p)
            {
                return frac(sin(dot(p, float2(127.1, 311.7))) * 43758.5453);
            }

            Varyings vert(Attributes input)
            {
                Varyings output;
                output.positionCS = TransformObjectToHClip(input.positionOS.xyz);
                output.uv = input.uv;
                output.color = input.color;
                return output;
            }

            float4 frag(Varyings input) : SV_Target
            {
                float mode = _Mode;
                if (mode < 0.5)
                {
                    discard;
                    return float4(0, 0, 0, 0);
                }

                float2 uv = GetNormalizedScreenSpaceUV(input.positionCS);
                float elapsed = _Elapsed;
                float time = _Time.y;

                // アスペクト比補正された中心からの相対座標
                float aspect = _ScreenParams.x / max(1.0, _ScreenParams.y);
                float2 q = (uv - _Center.xy) * float2(aspect, 1.0);
                float radius = length(q);

                // 清掃波フロント計算 (E14)
                // mode 1: 通常干渉ノイズ
                // mode 2: 清掃波除去 (0.65s〜3.5s で半径が外側へ拡大)
                float cleared = smoothstep(0.65, 3.5, elapsed);
                float front = lerp(-0.05, 2.0, cleared);
                float dirty = mode < 1.5 ? smoothstep(0.0, 1.3, elapsed) : smoothstep(front - 0.035, front + 0.035, radius);

                if (dirty < 0.001)
                {
                    // 清掃波リング境界発光 (mode 2)
                    if (mode > 1.5)
                    {
                        float boundary = exp(-pow((radius - front) / 0.018, 2.0));
                        if (boundary > 0.01)
                        {
                            return float4(float3(0.12, 0.32, 0.40) * boundary * 1.5, boundary * 0.85);
                        }
                    }
                    discard;
                    return float4(0, 0, 0, 0);
                }

                // --- 採用演出 E11: 7px 水平ストリップ変位 ＆ バースト ---
                float cycle = frac(time / 1.8);
                float periodic = exp(-pow((cycle - 0.5) / 0.045, 2.0));
                float attack = exp(-pow((elapsed - 0.85) / 0.13, 2.0));
                float burst = max(attack, elapsed > 1.4 ? periodic : 0.0);

                float frame = floor(time * 14.0);
                float height = _ScreenParams.y;
                float band = floor(uv.y * height / 7.0);

                // 間欠的な帯状ランダムシフト
                float picked = step(0.68, opticalHash(float2(band * 1.31, frame)));
                float direction = opticalHash(float2(band * 3.77, frame)) - 0.5;
                float shift = picked * direction * (3.0 + 15.0 * burst) / 1280.0 * dirty;
                float2 p = clamp(uv + float2(shift, 0.0), 0.001, 0.999);

                // 赤/シアン色収差スプリット
                float split = (1.4 + 4.0 * burst) / 1280.0 * dirty;

                float4 baseTex = float4(SampleSceneColor(p), 1.0);
                float4 redTex  = float4(SampleSceneColor(clamp(p + float2(split, 0.0), 0.001, 0.999)), 1.0);
                float4 cyanTex = float4(SampleSceneColor(clamp(p - float2(split, 0.0), 0.001, 0.999)), 1.0);

                float3 separated = float3(redTex.r, cyanTex.g, cyanTex.b);
                float3 color = lerp(baseTex.rgb, separated, 0.65 * dirty);

                // 高周波ノイズグレイン
                float2 screenPix = floor(uv * _ScreenParams.xy * 0.75);
                float grain = opticalHash(screenPix + float2(frame * 47.0, frame * 13.0)) - 0.5;
                float noisyBand = step(0.96, opticalHash(float2(floor(uv.y * height / 3.0), frame + 23.0))) * burst;

                color += grain * (0.02 + 0.10 * burst + 0.28 * noisyBand) * dirty;

                // レティクル・グリッチ痕跡ライン
                float trace = step(0.992, opticalHash(float2(floor(uv.y * height / 2.0), frame + 51.0))) * burst * dirty;
                color = lerp(color, float3(0.40, 0.48, 0.52), trace * 0.35);

                // 赤色妨害カラーティント (基底信号の最低視認性0.55を保持)
                float redStripe = step(0.72, sin(uv.y * 120.0 + time * 35.0)) * dirty * (0.3 + 0.4 * burst);
                color = lerp(color, float3(0.95, 0.15, 0.25) * (color.r + 0.5), redStripe * 0.45);

                // 清掃波リング発光 (mode 2)
                if (mode > 1.5)
                {
                    float boundary = exp(-pow((radius - front) / 0.018, 2.0));
                    color += float3(0.12, 0.32, 0.40) * boundary * 1.5;
                }

                // オーバーレイアルファ値: グリッチ帯と色収差、ノイズ部分を浮き上がらせる
                float alpha = saturate(dirty * (_Intensity * (0.45 + 0.45 * burst + redStripe * 0.35 + trace * 0.4)));

                return float4(color, alpha);
            }
            ENDHLSL
        }
    }
}
