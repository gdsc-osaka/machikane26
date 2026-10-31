Shader "Machikane/AdoptedCavity"
{
    Properties
    {
        _BaseMap ("Adopted Cavity Texture", 2D) = "white" {}
        _OpeningTime ("Opening Time", Float) = 6.5
        _OfflineMode ("Visual Mode", Float) = 0
        _EffectTime ("Effect Time", Float) = 0
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" "RenderPipeline"="UniversalPipeline" "Queue"="Geometry" }
        Pass
        {
            Name "AdoptedCavity"
            Tags { "LightMode"="UniversalForward" }
            Cull Off
            ZWrite On
            Blend SrcAlpha OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);
            CBUFFER_START(UnityPerMaterial)
                float _OpeningTime;
                float _OfflineMode;
                float _EffectTime;
            CBUFFER_END
            // Sampled from the adopted iOS cavity boundary in source Z-up coordinates.
static const float2 cavity_boundary[96]={float2(0.26017275,0.21829943),float2(0.25914505,0.20899792),float2(0.25804443,0.20630369),float2(0.26140270,0.20595315),float2(0.26709000,0.20595315),float2(0.28677354,0.21092754),float2(0.29967786,0.21132211),float2(0.30542928,0.21884068),float2(0.30602933,0.21884068),float2(0.30679129,0.21884068),float2(0.30792274,0.21884068),float2(0.30739331,0.21884068),float2(0.29944047,0.20808782),float2(0.29779413,0.19367426),float2(0.29857097,0.19392644),float2(0.29894730,0.19392644),float2(0.30082176,0.19539874),float2(0.29726639,0.19539874),float2(0.29785085,0.19539874),float2(0.29662379,0.19539874),float2(0.29945615,0.19539874),float2(0.29061678,0.18597556),float2(0.28630147,0.18492232),float2(0.28727255,0.18492232),float2(0.29084641,0.18492232),float2(0.28151775,0.18234917),float2(0.28385086,0.18234917),float2(0.28429281,0.18234917),float2(0.27884989,0.18132488),float2(0.29886784,0.19044173),float2(0.29734385,0.19044173),float2(0.29662133,0.19044173),float2(0.29477078,0.19044173),float2(0.29130829,0.19044173),float2(0.28052739,0.18798973),float2(0.28291153,0.19328491),float2(0.28217425,0.19496351),float2(0.28052262,0.19496351),float2(0.28114135,0.21063561),float2(0.27828189,0.21063561),float2(0.27660396,0.21063561),float2(0.27342668,0.21063561),float2(0.27385130,0.21606667),float2(0.26288425,0.21606667),float2(0.26218923,0.21836129),float2(0.26086121,0.21836129),float2(0.26034158,0.21836129),float2(0.25687421,0.21836129),float2(0.26413469,0.21836129),float2(0.25821855,0.21344997),float2(0.25697760,0.21344997),float2(0.26389857,0.21983796),float2(0.26122185,0.21983796),float2(0.25412361,0.21983796),float2(0.25336449,0.21983796),float2(0.25272584,0.21983796),float2(0.21965994,0.19896826),float2(0.21621107,0.19156877),float2(0.21104952,0.18901760),float2(0.21182382,0.18901760),float2(0.20328631,0.18901760),float2(0.21045281,0.19661647),float2(0.21325896,0.19661647),float2(0.21407440,0.19661647),float2(0.20680100,0.19661647),float2(0.20421792,0.19661647),float2(0.17745751,0.18110432),float2(0.17678592,0.18333116),float2(0.17541036,0.18333116),float2(0.17129296,0.18333116),float2(0.17110635,0.18333116),float2(0.17954393,0.18333116),float2(0.17985653,0.18736679),float2(0.18248729,0.18736679),float2(0.18324073,0.18736679),float2(0.18880343,0.18736679),float2(0.18653608,0.18736679),float2(0.18155260,0.17483720),float2(0.17854117,0.17483720),float2(0.17811936,0.18023427),float2(0.17854841,0.18023427),float2(0.19235591,0.19560813),float2(0.21537643,0.19560813),float2(0.22093808,0.19560813),float2(0.23093788,0.19710864),float2(0.23641713,0.20011462),float2(0.23512670,0.20011462),float2(0.23742759,0.20011462),float2(0.23740963,0.20011462),float2(0.24268756,0.20805383),float2(0.24979654,0.21693751),float2(0.24956943,0.22046527),float2(0.25235509,0.22046527),float2(0.25258358,0.22046527),float2(0.25617642,0.22046527),float2(0.25504709,0.22046527)};
            struct Attributes { float4 positionOS : POSITION; float2 uv : TEXCOORD0; };
            struct Varyings { float4 positionCS : SV_POSITION; float3 objectPos : TEXCOORD0; float2 uv : TEXCOORD1; };
            Varyings vert(Attributes input)
            {
                Varyings o;
                o.objectPos=input.positionOS.xyz;
                o.positionCS=TransformObjectToHClip(input.positionOS.xyz);
                o.uv=input.uv;
                return o;
            }
            float4 frag(Varyings input) : SV_Target
            {
                float3 p=float3(input.objectPos.x,-input.objectPos.z,input.objectPos.y);
                float3 rock=SAMPLE_TEXTURE2D(_BaseMap,sampler_BaseMap,input.uv).rgb;
                float r=length(p.xy),angle=atan2(p.y,p.x);
                if(angle<0.)angle+=6.283185307;
                float idx=angle*96./6.283185307;
                int i=(int)floor(idx)%96;
                float2 b=lerp(cavity_boundary[i],cavity_boundary[(i+1)%96],frac(idx));
                float speed=sqrt(max(0.,.01+.96*(b.x+.018)));
                float arrival=4.25+(speed-.1)/.48;
                float distance=max(0.,r-b.y)+.65*max(0.,p.z+.36);
                arrival+=.06+(sqrt(max(0.,speed*speed+3.6*distance))-speed)/1.8;
                float age=_OpeningTime-arrival,fade=smoothstep(0.,.12,age);
                float3 n=normalize(cross(ddx(p),ddy(p)));
                float lit=.5+.5*abs(dot(n,normalize(float3(.4,-.7,1.))));
                float lum=dot(rock,float3(.2126,.7152,.0722));
                rock=lerp(float3(lum,lum,lum),float3(.05,.10,.18),.35);
                float depth=lerp(1.,.4,saturate(-p.z/.42));
                float contact=1.-.32*(1.-smoothstep(.17,.26,r))*smoothstep(.28,.36,-p.z);
                float3 base=rock*lit*1.35*depth*contact;
                float3 dyed=lerp(base,base*(float3(.08,.18,.28)*1.5+float3(.05,.10,.15)),.25);
                float f=(age-.04)/.06,front=exp(-f*f);
                float3 color=lerp(float3(lum,lum,lum)*.18,dyed,fade)+float3(.10,.28,.36)*front*.18;
                int mode=(int)round(_OfflineMode);
                float clean=-.04+.40*smoothstep(.65,3.5,_EffectTime);
                float centerDistance=length(p-float3(0,0,-.25));
                float dirty=mode==1?smoothstep(0.,1.3,_EffectTime):mode==2?1.-smoothstep(clean-.018,clean+.018,centerDistance):0.;
                float noise=sin(dot(p.xy,float2(120.,240.))+floor(_Time.y*25.)*.13)*.5+.5;
                color=lerp(color,color*float3(1.25,.58,.72)+float3(.03,.05,.06)*noise,dirty*.55);
                float wave=(centerDistance-clean)/.008;
                if(mode==2)color+=float3(.10,.28,.36)*exp(-wave*wave)*.22;
                float alpha=_OpeningTime<4.25?0.:max(.12,fade*.95);
                clip(alpha-.01);
                return float4(max(color,0),alpha);
            }
            ENDHLSL
        }
    }
    FallBack "Hidden/Universal Render Pipeline/FallbackError"
}
