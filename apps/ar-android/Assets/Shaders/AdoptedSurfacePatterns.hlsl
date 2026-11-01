// Pattern, emission and edge functions ported from ar-ios/Sources/Resources/adopted-surface.metal.txt.
// Coordinates remain in the adopted Z-up model frame.
#ifndef MACHIKANE_ADOPTED_SURFACE_PATTERNS_INCLUDED
#define MACHIKANE_ADOPTED_SURFACE_PATTERNS_INCLUDED

// HLSL pow can produce NaN for negative bases even when the exponent is 2.
float adoptedSquare(float x) { return x*x; }

float3 evalBlackBismuth(
  float3 worldPos,
  float3 normal,
  float3 eyePos,
  float3 bary,
  float3 edgeMask,
  float3 edgeAltitudes,
  float3 baseTexColor,
  float emissionMask,
  float3 emissionColor,
  float edgeGain
) {
  float3 N = normalize(normal);
  float3 V = normalize(eyePos - worldPos);
  float3 L = normalize(float3(0.35, -0.65, 0.75));

  float NdotL = max(dot(N, L), 0.0);
  float facing = abs(dot(N, V));

  // #05070D: rgb(5, 7, 13) / 255
  float3 blackBase = float3(0.0196, 0.0275, 0.0510);

  // Depth / Cavity darkening
  float depthFade = clamp((worldPos.z + 0.45) / 0.40, 0.0, 1.0);
  float cavity = 0.25 + 0.75 * depthFade;

  // Diffuse
  float3 diffColor = blackBase * (0.50 + 0.65 * NdotL * cavity);

  // Cold steel specular
  float3 H = normalize(L + V);
  float NdotH = max(dot(N, H), 0.0);
  float specSharp = pow(NdotH, 64.0);
  float specBroad = pow(NdotH, 16.0);
  float3 coldSpec = float3(0.70, 0.85, 0.95) * (specSharp * 0.75 + specBroad * 0.15) * cavity;

  // Clearcoat
  float fresnel = pow(saturate(1.0 - facing), 3.5);
  float3 clearcoat = float3(0.12, 0.22, 0.35) * fresnel;

  // Physical-width oxide-film strips on the original crystal ridges.
  // Barycentric altitude gives true metre distance to each non-coplanar edge.
  float3 worldDistance=lerp(float3(1000.,1000.,1000.),bary*edgeAltitudes,edgeMask);
  float edgeDistance=min(worldDistance.x,min(worldDistance.y,worldDistance.z));
  float aa=clamp(fwidth(edgeDistance),0.000045,0.0003);
  float film=1.-smoothstep(0.00075-aa,0.00075+aa,edgeDistance);
  float innerBand=exp(-adoptedSquare((edgeDistance-0.0016)/max(0.00022,aa)))*0.22;
  float facingPhase=dot(N,float3(1.31,2.59,1.43))+dot(V,float3(2.3,1.4,1.8));
  // Continuous phase: no hard hue wrap as the observer moves.
  float interference=0.5+0.5*sin(facingPhase+edgeDistance*1550.);
  float3 violet=float3(.34,.08,.72),magenta=float3(.84,.12,.52),cyan=float3(0.,.72,.88);
  float3 oxide=interference<.5?lerp(violet,magenta,interference*2.):lerp(magenta,cyan,(interference-.5)*2.);
  float grazing=smoothstep(.08,.88,1.-facing);
  float3 softReflection=float3(.012,.020,.035)*(.3+.7*abs(dot(N,normalize(float3(-.6,-.2,.8)))));
  float3 surface=diffColor+coldSpec+clearcoat+softReflection;
  surface+=oxide*(film*.56+innerBand)*(.40+.60*grazing)*edgeGain;

  // Constellation emission
  if (emissionMask > 0.001) {
    surface += emissionColor * emissionMask;
  }

  return surface;
}
float2 lineProfile(float d, float feather, float glow) {
 float core=(1.-smoothstep(.00022,.00022+feather,d))+.18*(1.-smoothstep(.0004,.0012+feather,d));
 float falloff=glow>0.?glow*(.65*exp(-adoptedSquare(d/.003))+.35*exp(-adoptedSquare(d/.012))):0.;
 return float2(core,falloff);
}
float2 pointProfile(float d,float core,float outer,float glow) {
 float halo=glow>0.?glow*(.65*exp(-adoptedSquare(d/.003))+.35*exp(-adoptedSquare(d/.012))):0.;
 return float2((1.-smoothstep(core,outer,d))+.18*(1.-smoothstep(outer,outer+.0012,d)),halo);
}
float2 profileLine(float d,float aa,float glow){float falloff=glow>0.?glow*(.65*exp(-adoptedSquare(d/.003))+.35*exp(-adoptedSquare(d/.012))):0.;return float2(1.-smoothstep(.00025,.00025+aa,d),falloff);}
float2 profilePoint(float d,float aa,float glow){float falloff=glow>0.?glow*(.65*exp(-adoptedSquare(d/.003))+.35*exp(-adoptedSquare(d/.012))):0.;return float2(1.-smoothstep(.00095,.0013+aa,d),falloff);}
float3 patternStars(float2 coord,float glow) {
  float nearest = 1e6;
  float arrival = 0.0;
  float2 pointMask = float2(0.,0.);

  {float2 A=float2(-0.091556157,-0.075236271),B=float2(-0.051913852,-0.072122848),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.000000000,0.039764378,t);}}
  {float2 A=float2(-0.051913852,-0.072122848),B=float2(-0.025397853,-0.025473635),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.039764378,0.093422995,t);}}
  {float2 A=float2(-0.025397853,-0.025473635),B=float2(-0.042737237,0.016254244),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.093422995,0.138610053,t);}}
  {float2 A=float2(-0.042737237,0.016254244),B=float2(-0.046215037,0.033037133),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.138610053,0.155749494,t);}}
  {float2 A=float2(-0.046215037,0.033037133),B=float2(-0.036175443,0.048773542),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.155749494,0.174415721,t);}}
  {float2 A=float2(-0.036175443,0.048773542),B=float2(-0.036051514,0.054082552),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.174415721,0.179726177,t);}}
  {float2 A=float2(-0.036051514,0.054082552),B=float2(-0.015601214,0.069484970),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.179726177,0.205327920,t);}}
  {float2 A=float2(-0.015601214,0.069484970),B=float2(-0.004027620,0.087687683),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.205327920,0.226898428,t);}}
  {float2 A=float2(-0.036051514,0.054082552),B=float2(-0.055081084,0.090000000),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.179726177,0.220373288,t);}}
  {float2 A=float2(-0.036175443,0.048773542),B=float2(-0.087012900,0.050907266),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.174415721,0.225297936,t);}}
  {float2 A=float2(-0.087012900,0.050907266),B=float2(-0.113217113,0.051269489),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.225297936,0.251504653,t);}}
  {float2 A=float2(-0.042737237,0.016254244),B=float2(0.039264581,0.004964533),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.138610053,0.221385386,t);}}
  {float2 A=float2(0.039264581,0.004964533),B=float2(0.054195062,-0.003618544),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.221385386,0.238607130,t);}}
  {float2 A=float2(0.054195062,-0.003618544),B=float2(0.075998066,-0.006940213),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.238607130,0.260661709,t);}}
  {float2 A=float2(0.075998066,-0.006940213),B=float2(0.113217113,-0.030861515),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.260661709,0.304905196,t);}}
  {float2 A=float2(0.113217113,-0.030861515),B=float2(0.112086759,-0.090000000),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=lerp(0.304905196,0.364054483,t);}}

  pointMask=max(pointMask,pointProfile(length(coord-float2(0.113217113,-0.030861515)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(0.112086759,-0.090000000)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(0.075998066,-0.006940213)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(0.054195062,-0.003618544)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(0.039264581,0.004964533)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.004027620,0.087687683)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.015601214,0.069484970)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.025397853,-0.025473635)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.036051514,0.054082552)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.036175443,0.048773542)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.042737237,0.016254244)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.046215037,0.033037133)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.051913852,-0.072122848)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.055081084,0.090000000)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.087012900,0.050907266)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.091556157,-0.075236271)),0.000850,0.001250,glow));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.113217113,0.051269489)),0.000850,0.001250,glow));

  float feather = max(length(fwidth(coord)) * 0.6, 0.00009);
  float2 lineMask = lineProfile(nearest, feather,glow);
  return float3(max(lineMask.x,pointMask.x),arrival,max(lineMask.y,pointMask.y));
}
float segmentDistance(float2 p,float2 a,float2 b){float2 d=b-a;return length(p-a-clamp(dot(p-a,d)/dot(d,d),0.,1.)*d);}
float arcDistance(float2 p,float2 center,float radius,float lo,float hi){float2 q=p-center;float a=atan2(q.y,q.x);if(a<lo)a+=6.283185307;return length(q-radius*float2(cos(clamp(a,lo,hi)),sin(clamp(a,lo,hi))));}
float wipe(float along,float peel,float index,float count){if(peel<=0.)return 1.;if(peel>=1.)return 0.;float local=peel*count-index;if(local<=0.)return 1.;if(local>=1.)return 0.;return 1.-smoothstep(along-.08,along+.08,local);}
float peelFront(float along,float peel,float index,float count){if(peel<=0.||peel>=1.)return 0.;return exp(-adoptedSquare((peel*count-index-along)/.09))*wipe(along,peel,index,count);}
float2 patternA(float2 uv,float peel,float haloStrength){float2 value=float2(0.,0.);float aa=max(length(fwidth(uv))*.65,.00009);{float2 a=float2(-0.099100000,-0.027900000),b=float2(0.089900000,0.046800000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,profileLine(segmentDistance(uv,a,b),aa,haloStrength)*wipe(u,peel,0.0,11.0));}{float2 a=float2(-0.053200000,-0.079200000),b=float2(0.038600000,0.084600000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,profileLine(segmentDistance(uv,a,b),aa,haloStrength)*wipe(u,peel,1.0,11.0));}{float2 a=float2(-0.085600000,0.070200000),b=float2(0.105200000,-0.043200000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,profileLine(segmentDistance(uv,a,b),aa,haloStrength)*wipe(u,peel,2.0,11.0));}{float2 q=uv-float2(-0.002800000,0.005400000);float theta=atan2(q.y,q.x);if(theta<-0.550000000)theta+=6.283185307;float u=clamp((theta-(-0.550000000))/3.050000000,0.,1.);value=max(value,profileLine(arcDistance(uv,float2(-0.002800000,0.005400000),0.065700000,-0.550000000,2.500000000),aa,haloStrength)*wipe(u,peel,3.0,11.0));}{float2 q=uv-float2(-0.002800000,0.005400000);float theta=atan2(q.y,q.x);if(theta<2.950000000)theta+=6.283185307;float u=clamp((theta-(2.950000000))/2.233185307,0.,1.);value=max(value,profileLine(arcDistance(uv,float2(-0.002800000,0.005400000),0.107100000,2.950000000,5.183185307),aa,haloStrength)*wipe(u,peel,4.0,11.0));}value=max(value,profilePoint(length(uv-float2(-0.066700000,-0.053100000)),aa,haloStrength)*wipe(.5,peel,5.0,11.0));value=max(value,profilePoint(length(uv-float2(-0.055900000,0.046800000)),aa,haloStrength)*wipe(.5,peel,6.0,11.0));value=max(value,profilePoint(length(uv-float2(0.048500000,0.045900000)),aa,haloStrength)*wipe(.5,peel,7.0,11.0));value=max(value,profilePoint(length(uv-float2(0.062900000,-0.046800000)),aa,haloStrength)*wipe(.5,peel,8.0,11.0));value=max(value,profilePoint(length(uv-float2(-0.014500000,0.070200000)),aa,haloStrength)*wipe(.5,peel,9.0,11.0));value=max(value,profilePoint(length(uv-float2(0.016100000,-0.057600000)),aa,haloStrength)*wipe(.5,peel,10.0,11.0));return value;}
float2 patternB(float2 uv,float peel,float haloStrength){float2 value=float2(0.,0.);float aa=max(length(fwidth(uv))*.65,.00009);{float2 a=float2(-0.124000000,0.005000000),b=float2(-0.054000000,-0.062000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,profileLine(segmentDistance(uv,a,b),aa,haloStrength)*wipe(u,peel,0.0,12.0));}{float2 a=float2(-0.054000000,-0.062000000),b=float2(0.018000000,0.063000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,profileLine(segmentDistance(uv,a,b),aa,haloStrength)*wipe(u,peel,1.0,12.0));}{float2 a=float2(0.018000000,0.063000000),b=float2(0.104000000,0.018000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,profileLine(segmentDistance(uv,a,b),aa,haloStrength)*wipe(u,peel,2.0,12.0));}{float2 a=float2(-0.112000000,-0.065000000),b=float2(0.008000000,0.079000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,profileLine(segmentDistance(uv,a,b),aa,haloStrength)*wipe(u,peel,3.0,12.0));}{float2 a=float2(0.008000000,0.079000000),b=float2(0.092000000,-0.071000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,profileLine(segmentDistance(uv,a,b),aa,haloStrength)*wipe(u,peel,4.0,12.0));}{float2 a=float2(-0.104000000,0.029000000),b=float2(0.109000000,-0.017000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,profileLine(segmentDistance(uv,a,b),aa,haloStrength)*wipe(u,peel,5.0,12.0));}value=max(value,profilePoint(length(uv-float2(-0.096000000,0.029000000)),aa,haloStrength)*wipe(.5,peel,6.0,12.0));value=max(value,profilePoint(length(uv-float2(-0.054000000,-0.062000000)),aa,haloStrength)*wipe(.5,peel,7.0,12.0));value=max(value,profilePoint(length(uv-float2(0.018000000,0.063000000)),aa,haloStrength)*wipe(.5,peel,8.0,12.0));value=max(value,profilePoint(length(uv-float2(0.086000000,0.027000000)),aa,haloStrength)*wipe(.5,peel,9.0,12.0));value=max(value,profilePoint(length(uv-float2(0.067000000,-0.026000000)),aa,haloStrength)*wipe(.5,peel,10.0,12.0));value=max(value,profilePoint(length(uv-float2(-0.006000000,0.014000000)),aa,haloStrength)*wipe(.5,peel,11.0,12.0));return value;}
float frontA(float2 uv,float peel){float value=0.;float aa=max(length(fwidth(uv))*.65,.00009);{float2 a=float2(-0.099100000,-0.027900000),b=float2(0.089900000,0.046800000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,0.0,11.0));}{float2 a=float2(-0.053200000,-0.079200000),b=float2(0.038600000,0.084600000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,1.0,11.0));}{float2 a=float2(-0.085600000,0.070200000),b=float2(0.105200000,-0.043200000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,2.0,11.0));}{float2 q=uv-float2(-0.002800000,0.005400000);float theta=atan2(q.y,q.x);if(theta<-0.550000000)theta+=6.283185307;float u=clamp((theta-(-0.550000000))/3.050000000,0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,arcDistance(uv,float2(-0.002800000,0.005400000),0.065700000,-0.550000000,2.500000000)))*peelFront(u,peel,3.0,11.0));}{float2 q=uv-float2(-0.002800000,0.005400000);float theta=atan2(q.y,q.x);if(theta<2.950000000)theta+=6.283185307;float u=clamp((theta-(2.950000000))/2.233185307,0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,arcDistance(uv,float2(-0.002800000,0.005400000),0.107100000,2.950000000,5.183185307)))*peelFront(u,peel,4.0,11.0));}value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.066700000,-0.053100000))))*peelFront(.5,peel,5.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.055900000,0.046800000))))*peelFront(.5,peel,6.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.048500000,0.045900000))))*peelFront(.5,peel,7.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.062900000,-0.046800000))))*peelFront(.5,peel,8.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.014500000,0.070200000))))*peelFront(.5,peel,9.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.016100000,-0.057600000))))*peelFront(.5,peel,10.0,11.0));return value;}
float frontB(float2 uv,float peel){float value=0.;float aa=max(length(fwidth(uv))*.65,.00009);{float2 a=float2(-0.124000000,0.005000000),b=float2(-0.054000000,-0.062000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,0.0,12.0));}{float2 a=float2(-0.054000000,-0.062000000),b=float2(0.018000000,0.063000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,1.0,12.0));}{float2 a=float2(0.018000000,0.063000000),b=float2(0.104000000,0.018000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,2.0,12.0));}{float2 a=float2(-0.112000000,-0.065000000),b=float2(0.008000000,0.079000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,3.0,12.0));}{float2 a=float2(0.008000000,0.079000000),b=float2(0.092000000,-0.071000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,4.0,12.0));}{float2 a=float2(-0.104000000,0.029000000),b=float2(0.109000000,-0.017000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,5.0,12.0));}value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.096000000,0.029000000))))*peelFront(.5,peel,6.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.054000000,-0.062000000))))*peelFront(.5,peel,7.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.018000000,0.063000000))))*peelFront(.5,peel,8.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.086000000,0.027000000))))*peelFront(.5,peel,9.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.067000000,-0.026000000))))*peelFront(.5,peel,10.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.006000000,0.014000000))))*peelFront(.5,peel,11.0,12.0));return value;}
float centaurusCore(float2 uv,float widthScale){float v=0.;{float d=length(uv-float2(0.113217113,-0.030861515))/widthScale;v=max(v,exp(-adoptedSquare(d/0.000758950))+.15*exp(-adoptedSquare(d/0.001897375)));}{float d=length(uv-float2(0.112086759,-0.090000000))/widthScale;v=max(v,exp(-adoptedSquare(d/0.000979000))+.15*exp(-adoptedSquare(d/0.002447500)));}{float d=length(uv-float2(0.075998066,-0.006940213))/widthScale;v=max(v,exp(-adoptedSquare(d/0.001072000))+.15*exp(-adoptedSquare(d/0.002680000)));}{float d=length(uv-float2(0.054195062,-0.003618544))/widthScale;v=max(v,exp(-adoptedSquare(d/0.000863500))+.15*exp(-adoptedSquare(d/0.002158750)));}{float d=length(uv-float2(0.039264581,0.004964533))/widthScale;v=max(v,exp(-adoptedSquare(d/0.001124500))+.15*exp(-adoptedSquare(d/0.002811250)));}{float d=length(uv-float2(-0.004027620,0.087687683))/widthScale;v=max(v,exp(-adoptedSquare(d/0.001040500))+.15*exp(-adoptedSquare(d/0.002601250)));}{float d=length(uv-float2(-0.015601214,0.069484970))/widthScale;v=max(v,exp(-adoptedSquare(d/0.000868000))+.15*exp(-adoptedSquare(d/0.002170000)));}{float d=length(uv-float2(-0.025397853,-0.025473635))/widthScale;v=max(v,exp(-adoptedSquare(d/0.001105000))+.15*exp(-adoptedSquare(d/0.002762500)));}{float d=length(uv-float2(-0.036051514,0.054082552))/widthScale;v=max(v,exp(-adoptedSquare(d/0.000942100))+.15*exp(-adoptedSquare(d/0.002355250)));}{float d=length(uv-float2(-0.036175443,0.048773542))/widthScale;v=max(v,exp(-adoptedSquare(d/0.000935500))+.15*exp(-adoptedSquare(d/0.002338750)));}{float d=length(uv-float2(-0.042737237,0.016254244))/widthScale;v=max(v,exp(-adoptedSquare(d/0.001067500))+.15*exp(-adoptedSquare(d/0.002668750)));}{float d=length(uv-float2(-0.046215037,0.033037133))/widthScale;v=max(v,exp(-adoptedSquare(d/0.000869500))+.15*exp(-adoptedSquare(d/0.002173750)));}{float d=length(uv-float2(-0.051913852,-0.072122848))/widthScale;v=max(v,exp(-adoptedSquare(d/0.001363000))+.15*exp(-adoptedSquare(d/0.003407500)));}{float d=length(uv-float2(-0.055081084,0.090000000))/widthScale;v=max(v,exp(-adoptedSquare(d/0.001142500))+.15*exp(-adoptedSquare(d/0.002856250)));}{float d=length(uv-float2(-0.087012900,0.050907266))/widthScale;v=max(v,exp(-adoptedSquare(d/0.001103500))+.15*exp(-adoptedSquare(d/0.002758750)));}{float d=length(uv-float2(-0.091556157,-0.075236271))/widthScale;v=max(v,exp(-adoptedSquare(d/0.001448500))+.15*exp(-adoptedSquare(d/0.003621250)));}{float d=length(uv-float2(-0.113217113,0.051269489))/widthScale;v=max(v,exp(-adoptedSquare(d/0.000983500))+.15*exp(-adoptedSquare(d/0.002458750)));}return v;}
// Only used near an igniting star: return its local UV offset for the short flare.
float2 nearestCentaurusOffset(float2 uv){
 float2 best=float2(0.,0.);float bestD=1e6;
 {float2 q=uv-float2(0.113217113,-0.030861515);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(0.112086759,-0.090000000);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(0.075998066,-0.006940213);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(0.054195062,-0.003618544);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(0.039264581,0.004964533);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(-0.004027620,0.087687683);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(-0.015601214,0.069484970);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(-0.025397853,-0.025473635);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(-0.036051514,0.054082552);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(-0.036175443,0.048773542);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(-0.042737237,0.016254244);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(-0.046215037,0.033037133);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(-0.051913852,-0.072122848);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(-0.055081084,0.090000000);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(-0.087012900,0.050907266);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(-0.091556157,-0.075236271);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 {float2 q=uv-float2(-0.113217113,0.051269489);float d=dot(q,q);if(d<bestD){bestD=d;best=q;}}
 return best;
}

#endif
