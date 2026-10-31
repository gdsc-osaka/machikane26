Shader "Machikane/InterferenceFullscreen"
{
    Properties
    {
        _Mode ("Mode", Float) = 0
        _Elapsed ("Elapsed", Float) = 0
        _Center ("Center", Vector) = (0.5,0.5,0,0)
        _Intensity ("Intensity", Range(0,1)) = 1
    }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" }
        Pass
        {
            ZWrite Off ZTest Always Cull Off
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float _Mode;
                float _Elapsed;
                float4 _Center;
                float _Intensity;
            CBUFFER_END

            float opticalHash(float2 p) { return frac(sin(dot(p, float2(127.1, 311.7))) * 43758.5453); }
            float3 sceneColor(float2 uv) { return SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, uv).rgb; }

            half4 Frag(Varyings input) : SV_Target
            {
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
                // Blit.hlsl and URP's final scale/bias account for render-target orientation.
                float2 uv = input.texcoord;
                float aspect = _ScreenParams.x / max(1.0, _ScreenParams.y);
                float2 center = _Center.xy;
                #if UNITY_UV_STARTS_AT_TOP
                center.y = 1.0 - center.y;
                #endif
                float radius = length((uv - center) * float2(aspect, 1.0));
                float front = lerp(-0.05, 2.0, smoothstep(0.65, 3.5, _Elapsed));
                float dirty = _Mode < 1.5 ? smoothstep(0.0, 1.3, _Elapsed) : smoothstep(front - 0.035, front + 0.035, radius);
                float3 original = sceneColor(uv);
                if (dirty < 0.001) return half4(original, 1);

                float time = _Time.y;
                float burstPhase = (frac(time / 1.8) - 0.5) / 0.045;
                float attackPhase = (_Elapsed - 0.85) / 0.13;
                float burst = max(exp(-attackPhase * attackPhase), _Elapsed > 1.4 ? exp(-burstPhase * burstPhase) : 0.0);
                float frame = floor(time * 14.0);
                float height = _ScreenParams.y;
                float band = floor(uv.y * height / 7.0);
                float picked = step(0.68, opticalHash(float2(band * 1.31, frame)));
                float direction = opticalHash(float2(band * 3.77, frame)) - 0.5;
                float shift = picked * direction * (3.0 + 15.0 * burst) / 1280.0 * dirty;
                float2 p = clamp(uv + float2(shift, 0), 0.001, 0.999);
                float split = (1.4 + 4.0 * burst) / 1280.0 * dirty;
                float3 baseColor = sceneColor(p);
                float3 separated = float3(sceneColor(clamp(p + float2(split, 0), 0.001, 0.999)).r,
                                          sceneColor(clamp(p - float2(split, 0), 0.001, 0.999)).gb);
                float3 color = lerp(baseColor, separated, 0.55 * dirty);
                float grain = opticalHash(floor(uv * _ScreenParams.xy * .75) + float2(frame * 47, frame * 13)) - .5;
                float noisyBand = step(.96, opticalHash(float2(floor(uv.y * height / 3.0), frame + 23.0))) * burst;
                color += grain * (.018 + .09 * burst + .24 * noisyBand) * dirty;
                float trace = step(.992, opticalHash(float2(floor(uv.y * height / 2.0), frame + 51.0))) * burst * dirty;
                color = lerp(color, float3(.35, .42, .44), trace * .22);
                if (_Mode > 1.5)
                {
                    float x = (radius - front) / .018;
                    color += float3(.06, .16, .18) * exp(-x * x);
                }
                return half4(lerp(original, max(color, 0.0), saturate(_Intensity)), 1);
            }
            ENDHLSL
        }
    }
}
