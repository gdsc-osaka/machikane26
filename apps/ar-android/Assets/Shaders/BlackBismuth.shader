Shader "Machikane/BlackBismuth"
{
    Properties
    {
        _BaseMap ("Base Color Map", 2D) = "white" {}
        _NoiseAmount ("Interference Amount", Range(0,1)) = 0
        [Enum(None,0,Blue,1,Red,2,Green,3,Yellow,4,Purple,5)] _FilterMode ("Filter", Float) = 0
        _FilterBlend ("Filter Blend", Range(0,1)) = 1
        _PeelA ("Peel A", Range(0,1)) = 0
        _PeelB ("Peel B", Range(0,1)) = 0
        _PeelGlow ("Peel Glow", Float) = 0
        _PeelColor ("Peel Color", Float) = 0
        _SubstanceProjectorDistance ("Projector Distance (m)", Float) = 1.1
        _YawA ("Projector A (deg)", Float) = 90
        _YawB ("Projector B (deg)", Float) = 135
        _YawC ("Projector C (deg)", Float) = 210
        _ElevationDeg ("Projector Elevation (deg)", Float) = 45
        _IncomingFilter ("Forming Filter (-1: inactive)", Float) = -1
        _FilmExtent ("Film Half Extent", Float) = 0
        _FilmFill ("Film Fill", Range(0,1)) = 0
        _OpeningTime ("Opening Time", Float) = 6.5
        _ConstellationEmission ("Identification Fade", Range(0,1)) = 0
        _SmallPuzzleGlow ("Small Puzzle Glow", Range(0,1)) = 0
        _Step3Progress ("Final Scan Progress", Range(0,1)) = 0
        _ScreenCenterUV ("Screen Center UV", Vector) = (0.5,0.5,0,0)
        _ScreenColorRadius ("Screen Color Radius", Float) = 2
        _OfflineMode ("Visual Mode", Float) = 0
        _EffectTime ("Effect Time", Float) = 0
        _HotGlow ("Red Clue Glow", Range(0,1)) = 0
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" "RenderPipeline"="UniversalPipeline" "Queue"="Geometry" }
        Pass
        {
            Name "AdoptedSurface"
            Tags { "LightMode"="UniversalForward" }
            Cull Off
            ZWrite On
            Blend SrcAlpha OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "AdoptedSurfacePatterns.hlsl"

            struct Attributes
            {
                float4 positionOS : POSITION;
                float4 color : COLOR;
                float4 uv2 : TEXCOORD1;
                float4 uv3 : TEXCOORD2;
            };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 objectPos : TEXCOORD1;
                float3 barycentric : TEXCOORD2;
                float3 edgeAltitudes : TEXCOORD3;
                float3 edgeMasks : TEXCOORD4;
                float4 screenPos : TEXCOORD5;
            };
            CBUFFER_START(UnityPerMaterial)
                float _NoiseAmount, _FilterMode, _FilterBlend, _PeelA, _PeelB, _PeelGlow, _PeelColor;
                float _SubstanceProjectorDistance, _YawA, _YawB, _YawC, _ElevationDeg;
                float _IncomingFilter, _FilmExtent, _FilmFill, _OpeningTime;
                float _ConstellationEmission, _SmallPuzzleGlow, _Step3Progress;
                float4 _ScreenCenterUV;
                float _ScreenColorRadius, _OfflineMode, _EffectTime, _HotGlow;
            CBUFFER_END

            void projectorFrame(float yawDeg, float elevationDeg, out float3 right, out float3 up, out float3 forward)
            {
                float y = radians(yawDeg), e = radians(elevationDeg);
                right = float3(cos(y), 0, -sin(y));
                up = float3(-sin(y)*sin(e), cos(e), -cos(y)*sin(e));
                forward = float3(sin(y)*cos(e), sin(e), cos(y)*cos(e));
            }
            float2 projectPoint(float3 pos, float3 right, float3 forward, float distance)
            {
                float3 eye = forward * distance + float3(0, 0.25, 0);
                float actualDistance = length(eye);
                float3 aim = eye / max(actualDistance, 0.0001);
                float3 vertical = cross(aim, right);
                float3 r = pos - float3(0, -0.25, 0);
                return float2(dot(r,right), dot(r,vertical))*actualDistance / max(actualDistance-dot(r,aim),0.001);
            }
            Varyings vert(Attributes input)
            {
                Varyings o;
                o.objectPos = input.positionOS.xyz;
                o.positionWS = TransformObjectToWorld(o.objectPos);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.screenPos = ComputeScreenPos(o.positionCS);
                o.barycentric = input.color.rgb;
                o.edgeAltitudes = input.uv2.xyz;
                o.edgeMasks = input.uv3.xyz;
                return o;
            }
            float4 frag(Varyings input) : SV_Target
            {
                // The adopted iOS shader evaluates its geometry in the source Z-up frame.
                float3 p = float3(input.objectPos.x, -input.objectPos.z, input.objectPos.y);
                float3 viewWorld = normalize(_WorldSpaceCameraPos - input.positionWS);
                float3 viewObject = normalize(TransformWorldToObjectDir(viewWorld));
                float3 V = normalize(float3(viewObject.x, -viewObject.z, viewObject.y));
                float3 n = normalize(cross(ddx(p), ddy(p)));
                if (dot(n,V) < 0) n = -n;
                float3 bary = input.barycentric;
                float pa = saturate(_PeelA), pb = saturate(_PeelB);
                int filter = (int)round(_FilterMode);
                int offlineMode = (int)round(_OfflineMode);
                float effectTime = offlineMode == 6 ? saturate(_Step3Progress) : _EffectTime;

                // The forming/expanding film changes the pattern underneath its rectangle.
                float2 screenUV = input.screenPos.xy / max(input.screenPos.w, 0.0001);
                float2 topUV = float2(screenUV.x, 1.0-screenUV.y);
                if (_IncomingFilter >= 0 && _FilmFill > 0 &&
                    all(abs(topUV-float2(0.5,0.46)) <= _FilmExtent) &&
                    topUV.y >= 0.46 + _FilmExtent - 2.0*_FilmExtent*_FilmFill)
                    filter = (int)round(_IncomingFilter);

                float3 base = evalBlackBismuth(p,n,p+V,bary,input.edgeMasks,input.edgeAltitudes,
                                               float3(0,0,0),0,float3(0,0,0),filter>0?0.28:1.0);
                float3 rA,uA,fA,rB,uB,fB,rC,uC,fC;
                projectorFrame(_YawA,_ElevationDeg,rA,uA,fA);
                projectorFrame(_YawB,_ElevationDeg,rB,uB,fB);
                projectorFrame(_YawC,_ElevationDeg,rC,uC,fC);
                float d = clamp(_SubstanceProjectorDistance,0.5,2.5);
                float2 ua=projectPoint(input.objectPos,rA,fA,d);
                float2 ub=projectPoint(input.objectPos,rB,fB,d);
                float2 uc=projectPoint(input.objectPos,rC,fC,d);
                float a=0,b=0,star=0,halo=0;
                float3 graph=float3(0,0,0);
                float3 tint=filter==1?float3(.12,.72,1.):filter==2?float3(1.,.15,.27):
                            filter==3?float3(.12,.75,.32):filter==4?float3(.95,.8,.2):float3(.68,.35,.96);
                if (_PeelColor > .5 && _PeelColor < 1.5) tint=lerp(float3(.12,.72,1.),float3(1.,.15,.27),smoothstep(0.,1.,pa));
                if (_PeelColor > 1.5 && _PeelColor < 2.5) tint=lerp(float3(1.,.15,.27),float3(.68,.35,.96),smoothstep(0.,1.,pb));
                float active=filter>0 && filter<6 ? saturate(_FilterBlend) : 0;
                if (offlineMode==4) active*=lerp(1.,.15,smoothstep(0.,1.,effectTime));
                float identificationFade=offlineMode==5?saturate(_ConstellationEmission):1.;
                if (offlineMode==5) active=.12*identificationFade;
                if (offlineMode==7) active=0.;
                float hot=filter==2 && offlineMode==0?saturate(max(_HotGlow,_SmallPuzzleGlow)):0.;
                if (active>0.)
                {
                    float2 am=patternA(ua,pa,hot),bm=patternB(ub,pb,hot);
                    a=am.x; b=bm.x; graph=patternStars(uc,hot); star=graph.x;
                    halo=max(am.y,max(bm.y,graph.z));
                }
                float signal=max(a,max(b,star))*active;
                float facing=.35+.65*pow(abs(dot(n,V)),.65);
                float front=active>0.?max(pa>0.&&pa<1.?frontA(ua,pa):0.,pb>0.&&pb<1.?frontB(ub,pb):0.):0.;
                float starGain=filter==5?4.:1.;
                if (filter==5 && offlineMode==6) starGain=lerp(4.,1.2,smoothstep(0.,.12,effectTime));
                if (filter==5 && (offlineMode==4||offlineMode==5)) starGain=1.2;
                float normalGain=offlineMode==3?.35:(filter==2&&offlineMode==0?.70:1.35);
                float core=max(a,max(b,star)),pulse=1.+.06*sin(_Time.y*3.5);
                float3 color=base*lerp(1.,.82,hot)+(tint*.9+float3(.14,.14,.14))*(max(a,b)+star*starGain)*active*facing*normalGain;
                float reflected=abs(dot(n,normalize(float3(.35,-.45,.82))));
                color+=float3(.72,.24,.16)*core*hot*.70*facing*pulse*(.85+.35*reflected);
                color+=float3(.62,.075,.045)*halo*(.70+.55*reflected)*hot;
                color+=float3(.72,.9,1.)*front*facing;
                float starWidth=offlineMode==6?lerp(1.,2.5,smoothstep(0.,.12,effectTime)):(offlineMode==4||offlineMode==5)?2.5:1.;
                float starPoints=active>0.?centaurusCore(uc,starWidth):0.;
                float boost=(_PeelA>=1. && _PeelB>=1. && offlineMode>=4)?1.:0.;
                if (active>0.) color+=float3(.58,.78,.86)*starPoints*active*(.4+.6*boost);
                if (active>0. && (offlineMode==4||offlineMode==5||offlineMode==6))
                {
                    float learned=1.,ignition=0.,age=0.,progress=1.;
                    if (offlineMode==6)
                    {
                        progress=saturate(effectTime);
                        float head=progress*.46; age=head-graph.y;
                        learned=smoothstep(0.,.035,progress)*(1.-smoothstep(head-.012,head+.012,graph.y));
                        ignition=smoothstep(0.,.006,age)*(1.-smoothstep(.020,.070,age))*(1.-smoothstep(.86,1.,progress));
                        float transmission=exp(-adoptedSquare(age/.016))*graph.x*(1.-smoothstep(.82,1.,progress));
                        color+=float3(.06,.22,.28)*transmission*facing;
                    }
                    color=lerp(color,max(color,base+float3(.16,.92,1.10)*starPoints*1.6*learned*facing),identificationFade);
                    if (offlineMode==6 && learned>.001 && starPoints>.00000001)
                    {
                        float2 q=nearestCentaurusOffset(uc);
                        float focus=smoothstep(.002,.045,age),sigma=lerp(.011,.006,focus);
                        float scatter=exp(-dot(q,q)/(sigma*sigma));
                        float coreLight=exp(-dot(q,q)/(.0015*.0015));
                        float horizontal=exp(-adoptedSquare(q.y/.0009)-adoptedSquare(q.x/.009));
                        float vertical=exp(-adoptedSquare(q.x/.0009)-adoptedSquare(q.y/.0055));
                        float variation=.88+.12*sin(dot(uc-q,float2(83.,137.)));
                        float settle=1.-smoothstep(.86,1.,progress);
                        color+=(float3(.14,.27,.48)*scatter*(.14+.32*ignition)
                            +float3(.74,.88,1.)*coreLight*(.12+.46*ignition)
                            +float3(.32,.68,.82)*(horizontal+.55*vertical)*ignition*.26)*variation*learned*settle*facing;
                    }
                    if (offlineMode==4||offlineMode==5)
                    {
                        float scan=offlineMode==5?1.:saturate(effectTime);
                        float reverse=2.-2.*scan;
                        float eased=scan<.5?4.*scan*scan*scan:1.-reverse*reverse*reverse*.5;
                        float head=lerp(.105,-.105,eased);
                        float scanned=smoothstep(head-.004,head+.004,uc.y);
                        float3 cyan=base+float3(.10,.85,1.05)*(star*1.1+starPoints*.8)*facing;
                        color=lerp(color,max(color,cyan),scanned*identificationFade);
                    }
                }
                float clear=offlineMode==2?smoothstep(.65,3.5,effectTime):0.;
                float pollution=offlineMode==1?smoothstep(0.,1.3,effectTime):offlineMode==2?1.:0.;
                float cleanRadius=-.04+.40*clear;
                float dirty=pollution*smoothstep(cleanRadius-.018,cleanRadius+.018,length(p-float3(0,0,-.25)));
                if (dirty>0.)
                {
                    float facetNoise=sin(dot(p.xy,float2(120.,240.))+floor(_Time.y*25.)*.13)*.5+.5;
                    float3 anomaly=lerp(float3(.92,.18,.14),float3(.15,.75,.90),facetNoise*.4);
                    float3 polluted=lerp(tint,anomaly,dirty*.82);
                    color=min(base+polluted*signal*facing*(1.-.45*dirty)+anomaly*signal*facing*dirty*(.12+.16*facetNoise),float3(.97,.97,.97));
                    float phase=sin(dot(n,float3(3.7,7.1,5.3))+dot(p,float3(37.,21.,29.))+_Time.y*4.5);
                    float2 displacement=float2(dot(n,float3(.7,.3,.2)),dot(n,float3(.2,.8,.4)))*(1.2+dirty*1.6)*dirty*(.7+.3*phase);
                    float change=ddx(signal)*displacement.x+ddy(signal)*displacement.y;
                    float redSignal=clamp(signal+change,0.,1.2),cyanSignal=clamp(signal-change,0.,1.2);
                    float3 separated=base+float3(polluted.r*redSignal,polluted.g*cyanSignal,polluted.b*cyanSignal)*active*facing;
                    color=lerp(color,separated,.65*dirty);
                }
                if (offlineMode==2)
                {
                    float x=(length(p-float3(0,0,-.25))-cleanRadius)/.008;
                    float sweep=exp(-x*x);
                    color+=float3(.48,.9,1.)*sweep*(signal*.65+max(bary.x,max(bary.y,bary.z))*.03)*facing;
                }
                if (offlineMode==3)
                {
                    const float localLength=.138610053;
                    float local=graph.y<=localLength+.0005?graph.x:0.;
                    float gradient=1.-.42*saturate(graph.y/localLength),wave=0.;
                    for (int i=0;i<2;i++)
                    {
                        float phase=(effectTime-(i==0?2.:4.5))/1.9;
                        if (phase>0.&&phase<1.)
                        {
                            float head=i==0?localLength*phase:localLength*(1.-phase);
                            float x=(graph.y-head)/.010, envelope=sin(3.141592654*phase);
                            wave=max(wave,exp(-x*x)*envelope*envelope);
                        }
                    }
                    float trailDistance=localLength*smoothstep(2.,3.9,effectTime);
                    float trail=(1.-smoothstep(trailDistance-.006,trailDistance+.006,graph.y))*.68*smoothstep(2.,2.12,effectTime);
                    color=max(color,base+float3(.68,.93,1.)*max(wave,trail)*local*gradient*1.85*facing);
                }
                float alpha=1.;
                if (_OpeningTime<6.5)
                {
                    float scanZ=-.4*smoothstep(.7,3.5,_OpeningTime);
                    clip(p.z-scanZ);
                    float4 centerClip=TransformObjectToHClip(float3(0,-.25,0));
                    float4 centerScreen=ComputeScreenPos(centerClip);
                    float2 ndc=2.*screenUV-1.;
                    float2 centerNdc=2.*centerScreen.xy/max(centerScreen.w,.001)-1.;
                    float2 focal=max(abs(float2(UNITY_MATRIX_P._m00,UNITY_MATRIX_P._m11)),float2(.001,.001));
                    float3 centerView=TransformWorldToView(TransformObjectToWorld(float3(0,-.25,0)));
                    float radius=length((ndc-centerNdc)/focal)*abs(centerView.z)+sin(dot(p,float3(12.,9.,15.)))*.002;
                    float travel=max(0.,_OpeningTime-4.25),materialRadius=-.018+.1*travel+.24*travel*travel;
                    float material=_OpeningTime<4.25?0.:1.-smoothstep(materialRadius-.009,materialRadius+.009,radius);
                    float3 wire=(1.-smoothstep(float3(0,0,0),fwidth(bary)*1.15,bary))*input.edgeMasks;
                    float q=(p.z-scanZ)/.0028,laser=exp(-q*q);
                    alpha=lerp(max(max(wire.x,max(wire.y,wire.z))*.88,laser*.92),1.,material);
                    color=lerp(float3(.25,.78,.94)*(1.65+laser*2.2),color,material);
                    color+=float3(.25,.78,.94)*(1.-smoothstep(.003,.018,abs(radius-materialRadius)))*step(4.25,_OpeningTime)*.35;
                }
                clip(alpha-.015);
                return float4(max(color,0),alpha);
            }
            ENDHLSL
        }
    }
    FallBack "Hidden/Universal Render Pipeline/FallbackError"
}
