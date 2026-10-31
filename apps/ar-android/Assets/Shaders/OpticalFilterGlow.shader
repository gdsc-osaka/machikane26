Shader "Machikane/OpticalFilterGlow"
{
    Properties
    {
        [PerRendererData] _MainTex ("Sprite Texture", 2D) = "white" {}
        _BaseColor ("Current Color", Color) = (0,0,0,0)
        _IncomingColor ("Incoming Color", Color) = (0,0,0,0)
        _FilmActive ("Film Active", Float) = 0
        _FilmExtent ("Film Half Extent", Float) = 0
        _FilmFill ("Film Fill", Range(0,1)) = 0
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" "IgnoreProjector"="True" }
        Pass
        {
            Cull Off ZWrite Off ZTest Always
            Blend SrcAlpha OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            CBUFFER_START(UnityPerMaterial)
                float4 _BaseColor, _IncomingColor;
                float _FilmActive, _FilmExtent, _FilmFill;
            CBUFFER_END
            struct Attributes { float4 positionOS : POSITION; };
            struct Varyings { float4 positionCS : SV_POSITION; float4 screenPos : TEXCOORD0; };
            Varyings vert(Attributes i) { Varyings o; o.positionCS=TransformObjectToHClip(i.positionOS.xyz); o.screenPos=ComputeScreenPos(o.positionCS); return o; }
            float4 frag(Varyings i) : SV_Target
            {
                float2 uv = i.screenPos.xy / max(i.screenPos.w, .0001);
                uv.y = 1. - uv.y;
                bool inside = _FilmActive > .5 && _FilmFill > 0. && all(abs(uv-float2(.5,.46)) <= _FilmExtent) &&
                              uv.y >= .46 + _FilmExtent - 2. * _FilmExtent * _FilmFill;
                float4 tint = inside ? _IncomingColor : _BaseColor;
                float radial = saturate((length((uv - .5) * _ScreenParams.xy) - 80.) / 520.);
                return float4(tint.rgb, tint.a * lerp(.04, .10, radial));
            }
            ENDHLSL
        }
    }
}
