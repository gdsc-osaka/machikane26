Shader "Machikane/OpticalFilm"
{
    Properties
    {
        [PerRendererData] _MainTex ("Sprite Texture", 2D) = "white" {}
        _Color ("Film Color", Color) = (1,1,1,1)
        _Fill ("Filled Fraction", Range(0,1)) = 0
        _PassAge ("Pass Age", Float) = -1
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" "IgnoreProjector"="True" "CanUseSpriteAtlas"="True" }
        Cull Off Lighting Off ZWrite Off ZTest [unity_GUIZTestMode]
        Blend SrcAlpha OneMinusSrcAlpha
        Pass
        {
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            struct appdata { float4 vertex : POSITION; float2 uv : TEXCOORD0; float4 color : COLOR; };
            struct v2f { float4 vertex : SV_POSITION; float2 uv : TEXCOORD0; float4 color : COLOR; };
            fixed4 _Color; float _Fill; float _PassAge;
            v2f vert(appdata v) { v2f o; o.vertex=UnityObjectToClipPos(v.vertex); o.uv=v.uv; o.color=v.color; return o; }
            fixed4 frag(v2f i) : SV_Target
            {
                float2 uv = i.uv;
                float edge = min(min(uv.x, 1-uv.x), min(uv.y, 1-uv.y));
                float rim = 1-smoothstep(.002, .007, edge);
                if (_PassAge >= 0)
                {
                    float inner = 1-smoothstep(.002, .005, abs(edge-.012));
                    float lockFlash = saturate(1-_PassAge/.13);
                    float corner = step(min(uv.x,1-uv.x), .24) * step(min(uv.y,1-uv.y), .025)
                                 + step(min(uv.y,1-uv.y), .24) * step(min(uv.x,1-uv.x), .025);
                    float alpha = saturate(rim*.85 + inner*.45 + corner*lockFlash*.55);
                    return fixed4(lerp(_Color.rgb, 1, inner*.45 + corner*lockFlash*.35), alpha * i.color.a);
                }
                float deposited = step(uv.y, saturate(_Fill));
                float2 grid = frac(uv * float2(24,18));
                float cell = step(.07, grid.x) * step(.07, grid.y) * step(grid.x,.93) * step(grid.y,.93);
                float arrival = saturate((_Fill - uv.y) * 18);
                float flash = (1-arrival)*(1-arrival);
                float scanline = 1-smoothstep(.02,.12,frac(uv.y*60));
                float front = 1-smoothstep(.002,.012,abs(uv.y-_Fill));
                float border = rim * deposited;
                float alpha = deposited*(cell*(.045+.28*flash)+scanline*.045) + front*.68 + border*.5;
                return fixed4(_Color.rgb, saturate(alpha) * i.color.a);
            }
            ENDHLSL
        }
    }
}
