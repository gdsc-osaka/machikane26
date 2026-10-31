Shader "Machikane/OpticalFilterOverlay"
{
    Properties
    {
        [PerRendererData] _MainTex ("Sprite Texture", 2D) = "white" {}
        _BaseTransmission ("Current Transmission", Color) = (1,1,1,1)
        _IncomingTransmission ("Incoming Transmission", Color) = (1,1,1,1)
        _FilmActive ("Film Active", Float) = 0
        _FilmExtent ("Film Half Extent", Float) = 0
        _FilmFill ("Film Fill", Range(0,1)) = 0
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" "IgnoreProjector"="True" "CanUseSpriteAtlas"="True" }
        Pass
        {
            Cull Off ZWrite Off ZTest Always
            Blend DstColor Zero
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            CBUFFER_START(UnityPerMaterial)
                float4 _BaseTransmission;
                float4 _IncomingTransmission;
                float _FilmActive;
                float _FilmExtent;
                float _FilmFill;
            CBUFFER_END
            struct Attributes { float4 positionOS : POSITION; };
            struct Varyings { float4 positionCS : SV_POSITION; float4 screenPos : TEXCOORD0; };
            Varyings vert(Attributes i) { Varyings o; o.positionCS=TransformObjectToHClip(i.positionOS.xyz); o.screenPos=ComputeScreenPos(o.positionCS); return o; }
            float4 frag(Varyings i) : SV_Target
            {
                float2 uv=i.screenPos.xy/max(i.screenPos.w,.0001);
                uv.y=1.-uv.y;
                bool inside=_FilmActive>.5 && _FilmFill>0. && all(abs(uv-float2(.5,.46))<=_FilmExtent) &&
                            uv.y>=.46+_FilmExtent-2.*_FilmExtent*_FilmFill;
                float3 transmission=inside?_IncomingTransmission.rgb:_BaseTransmission.rgb;
                return float4(lerp(float3(1,1,1),transmission,.55),1);
            }
            ENDHLSL
        }
    }
}
