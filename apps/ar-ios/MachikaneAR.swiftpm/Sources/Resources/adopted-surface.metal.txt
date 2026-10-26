// Generated from the adopted renderer and measured production projection configuration.
// Blender(x,y,z) -> RealityKit(x,z,-y); metre positions remain floor-relative.
#include <metal_stdlib>
#include <RealityKit/RealityKit.h>
using namespace metal;
constant float3 rightA=float3(0.000000000,1.000000000,0.000000000);
constant float3 upA=float3(-0.707106781,0.000000000,0.707106781);
constant float3 forwardA=float3(0.707106781,-0.000000000,0.707106781);
constant float3 rightB=float3(-0.707106781,0.707106781,0.000000000);
constant float3 upB=float3(-0.500000000,-0.500000000,0.707106781);
constant float3 forwardB=float3(0.500000000,0.500000000,0.707106781);
constant float3 rightC=float3(-0.866025404,-0.500000000,0.000000000);
constant float3 upC=float3(0.353553391,-0.612372436,0.707106781);
constant float3 forwardC=float3(-0.353553391,0.612372436,0.707106781);
float3 evalBlackBismuth(
  float3 worldPos,
  float3 normal,
  float3 eyePos,
  float3 bary,
  float3 edgeMask,
  float3 edgeAltitudes,
  float3 baseTexColor,
  float emissionMask,
  float3 emissionColor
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
  float fresnel = pow(1.0 - facing, 3.5);
  float3 clearcoat = float3(0.12, 0.22, 0.35) * fresnel;

  // Physical-width oxide-film strips on the original crystal ridges.
  // Barycentric altitude gives true metre distance to each non-coplanar edge.
  float3 worldDistance=mix(float3(1000.),bary*edgeAltitudes,edgeMask);
  float edgeDistance=min(worldDistance.x,min(worldDistance.y,worldDistance.z));
  float aa=clamp(fwidth(edgeDistance),0.000045,0.0003);
  float film=1.-smoothstep(0.00075-aa,0.00075+aa,edgeDistance);
  float innerBand=exp(-pow((edgeDistance-0.0016)/max(0.00022,aa),2.))*0.22;
  float facingPhase=dot(N,float3(1.31,2.59,1.43))+dot(V,float3(2.3,1.4,1.8));
  // Continuous phase: no hard hue wrap as the observer moves.
  float interference=0.5+0.5*sin(facingPhase+edgeDistance*1550.);
  float3 violet=float3(.34,.08,.72),magenta=float3(.84,.12,.52),cyan=float3(0.,.72,.88);
  float3 oxide=interference<.5?mix(violet,magenta,interference*2.):mix(magenta,cyan,(interference-.5)*2.);
  float grazing=smoothstep(.08,.88,1.-facing);
  float3 softReflection=float3(.012,.020,.035)*(.3+.7*abs(dot(N,normalize(float3(-.6,-.2,.8)))));
  float3 surface=diffColor+coldSpec+clearcoat+softReflection;
  surface+=oxide*(film*.56+innerBand)*(.40+.60*grazing);

  // Constellation emission
  if (emissionMask > 0.001) {
    surface += emissionColor * emissionMask;
  }

  return surface;
}
float lineProfile(float d, float feather) {
  return (1.0 - smoothstep(0.00022, 0.00022 + feather, d)) + 0.18 * (1.0 - smoothstep(0.0004, 0.0012 + feather, d));
}
float pointProfile(float d, float core, float outer) {
  return (1.0 - smoothstep(core, outer, d)) + 0.18 * (1.0 - smoothstep(outer, outer + 0.0012, d));
}
float2 patternStars(float2 coord) {
  float nearest = 1e6;
  float arrival = 0.0;
  float pointMask = 0.0;

  {float2 A=float2(-0.091556157,-0.075236271),B=float2(-0.051913852,-0.072122848),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.000000000,0.039764378,t);}}
  {float2 A=float2(-0.051913852,-0.072122848),B=float2(-0.025397853,-0.025473635),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.039764378,0.093422995,t);}}
  {float2 A=float2(-0.025397853,-0.025473635),B=float2(-0.042737237,0.016254244),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.093422995,0.138610053,t);}}
  {float2 A=float2(-0.042737237,0.016254244),B=float2(-0.046215037,0.033037133),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.138610053,0.155749494,t);}}
  {float2 A=float2(-0.046215037,0.033037133),B=float2(-0.036175443,0.048773542),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.155749494,0.174415721,t);}}
  {float2 A=float2(-0.036175443,0.048773542),B=float2(-0.036051514,0.054082552),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.174415721,0.179726177,t);}}
  {float2 A=float2(-0.036051514,0.054082552),B=float2(-0.015601214,0.069484970),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.179726177,0.205327920,t);}}
  {float2 A=float2(-0.015601214,0.069484970),B=float2(-0.004027620,0.087687683),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.205327920,0.226898428,t);}}
  {float2 A=float2(-0.036051514,0.054082552),B=float2(-0.055081084,0.090000000),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.179726177,0.220373288,t);}}
  {float2 A=float2(-0.036175443,0.048773542),B=float2(-0.087012900,0.050907266),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.174415721,0.225297936,t);}}
  {float2 A=float2(-0.087012900,0.050907266),B=float2(-0.113217113,0.051269489),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.225297936,0.251504653,t);}}
  {float2 A=float2(-0.042737237,0.016254244),B=float2(0.039264581,0.004964533),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.138610053,0.221385386,t);}}
  {float2 A=float2(0.039264581,0.004964533),B=float2(0.054195062,-0.003618544),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.221385386,0.238607130,t);}}
  {float2 A=float2(0.054195062,-0.003618544),B=float2(0.075998066,-0.006940213),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.238607130,0.260661709,t);}}
  {float2 A=float2(0.075998066,-0.006940213),B=float2(0.113217113,-0.030861515),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.260661709,0.304905196,t);}}
  {float2 A=float2(0.113217113,-0.030861515),B=float2(0.112086759,-0.090000000),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.304905196,0.364054483,t);}}

  pointMask=max(pointMask,pointProfile(length(coord-float2(0.113217113,-0.030861515)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(0.112086759,-0.090000000)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(0.075998066,-0.006940213)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(0.054195062,-0.003618544)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(0.039264581,0.004964533)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.004027620,0.087687683)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.015601214,0.069484970)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.025397853,-0.025473635)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.036051514,0.054082552)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.036175443,0.048773542)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.042737237,0.016254244)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.046215037,0.033037133)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.051913852,-0.072122848)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.055081084,0.090000000)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.087012900,0.050907266)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.091556157,-0.075236271)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-float2(-0.113217113,0.051269489)),0.000850,0.001250));

  float feather = max(length(fwidth(coord)) * 0.6, 0.00009);
  float lineMask = lineProfile(nearest, feather);
  return float2(max(lineMask, pointMask), arrival);
}
float segmentDistance(float2 p,float2 a,float2 b){float2 d=b-a;return length(p-a-clamp(dot(p-a,d)/dot(d,d),0.,1.)*d);}
float arcDistance(float2 p,float2 center,float radius,float lo,float hi){float2 q=p-center;float a=atan2(q.y,q.x);if(a<lo)a+=6.283185307;return length(q-radius*float2(cos(clamp(a,lo,hi)),sin(clamp(a,lo,hi))));}
float wipe(float along,float peel,float index,float count){if(peel<=0.)return 1.;if(peel>=1.)return 0.;float local=peel*count-index;if(local<=0.)return 1.;if(local>=1.)return 0.;return 1.-smoothstep(along-.08,along+.08,local);}
float peelFront(float along,float peel,float index,float count){if(peel<=0.||peel>=1.)return 0.;return exp(-pow((peel*count-index-along)/.09,2.))*wipe(along,peel,index,count);}
float patternA(float2 uv,float peel){float value=0.;float aa=max(length(fwidth(uv))*.65,.00009);{float2 a=float2(-0.099100000,-0.027900000),b=float2(0.089900000,0.046800000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*wipe(u,peel,0.0,11.0));}{float2 a=float2(-0.053200000,-0.079200000),b=float2(0.038600000,0.084600000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*wipe(u,peel,1.0,11.0));}{float2 a=float2(-0.085600000,0.070200000),b=float2(0.105200000,-0.043200000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*wipe(u,peel,2.0,11.0));}{float2 q=uv-float2(-0.002800000,0.005400000);float theta=atan2(q.y,q.x);if(theta<-0.550000000)theta+=6.283185307;float u=clamp((theta-(-0.550000000))/3.050000000,0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,arcDistance(uv,float2(-0.002800000,0.005400000),0.065700000,-0.550000000,2.500000000)))*wipe(u,peel,3.0,11.0));}{float2 q=uv-float2(-0.002800000,0.005400000);float theta=atan2(q.y,q.x);if(theta<2.950000000)theta+=6.283185307;float u=clamp((theta-(2.950000000))/2.233185307,0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,arcDistance(uv,float2(-0.002800000,0.005400000),0.107100000,2.950000000,5.183185307)))*wipe(u,peel,4.0,11.0));}value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.066700000,-0.053100000))))*wipe(.5,peel,5.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.055900000,0.046800000))))*wipe(.5,peel,6.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.048500000,0.045900000))))*wipe(.5,peel,7.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.062900000,-0.046800000))))*wipe(.5,peel,8.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.014500000,0.070200000))))*wipe(.5,peel,9.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.016100000,-0.057600000))))*wipe(.5,peel,10.0,11.0));return value;}
float patternB(float2 uv,float peel){float value=0.;float aa=max(length(fwidth(uv))*.65,.00009);{float2 a=float2(-0.124000000,0.005000000),b=float2(-0.054000000,-0.062000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*wipe(u,peel,0.0,12.0));}{float2 a=float2(-0.054000000,-0.062000000),b=float2(0.018000000,0.063000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*wipe(u,peel,1.0,12.0));}{float2 a=float2(0.018000000,0.063000000),b=float2(0.104000000,0.018000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*wipe(u,peel,2.0,12.0));}{float2 a=float2(-0.112000000,-0.065000000),b=float2(0.008000000,0.079000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*wipe(u,peel,3.0,12.0));}{float2 a=float2(0.008000000,0.079000000),b=float2(0.092000000,-0.071000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*wipe(u,peel,4.0,12.0));}{float2 a=float2(-0.104000000,0.029000000),b=float2(0.109000000,-0.017000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*wipe(u,peel,5.0,12.0));}value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.096000000,0.029000000))))*wipe(.5,peel,6.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.054000000,-0.062000000))))*wipe(.5,peel,7.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.018000000,0.063000000))))*wipe(.5,peel,8.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.086000000,0.027000000))))*wipe(.5,peel,9.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.067000000,-0.026000000))))*wipe(.5,peel,10.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.006000000,0.014000000))))*wipe(.5,peel,11.0,12.0));return value;}
float frontA(float2 uv,float peel){float value=0.;float aa=max(length(fwidth(uv))*.65,.00009);{float2 a=float2(-0.099100000,-0.027900000),b=float2(0.089900000,0.046800000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,0.0,11.0));}{float2 a=float2(-0.053200000,-0.079200000),b=float2(0.038600000,0.084600000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,1.0,11.0));}{float2 a=float2(-0.085600000,0.070200000),b=float2(0.105200000,-0.043200000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,2.0,11.0));}{float2 q=uv-float2(-0.002800000,0.005400000);float theta=atan2(q.y,q.x);if(theta<-0.550000000)theta+=6.283185307;float u=clamp((theta-(-0.550000000))/3.050000000,0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,arcDistance(uv,float2(-0.002800000,0.005400000),0.065700000,-0.550000000,2.500000000)))*peelFront(u,peel,3.0,11.0));}{float2 q=uv-float2(-0.002800000,0.005400000);float theta=atan2(q.y,q.x);if(theta<2.950000000)theta+=6.283185307;float u=clamp((theta-(2.950000000))/2.233185307,0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,arcDistance(uv,float2(-0.002800000,0.005400000),0.107100000,2.950000000,5.183185307)))*peelFront(u,peel,4.0,11.0));}value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.066700000,-0.053100000))))*peelFront(.5,peel,5.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.055900000,0.046800000))))*peelFront(.5,peel,6.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.048500000,0.045900000))))*peelFront(.5,peel,7.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.062900000,-0.046800000))))*peelFront(.5,peel,8.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.014500000,0.070200000))))*peelFront(.5,peel,9.0,11.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.016100000,-0.057600000))))*peelFront(.5,peel,10.0,11.0));return value;}
float frontB(float2 uv,float peel){float value=0.;float aa=max(length(fwidth(uv))*.65,.00009);{float2 a=float2(-0.124000000,0.005000000),b=float2(-0.054000000,-0.062000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,0.0,12.0));}{float2 a=float2(-0.054000000,-0.062000000),b=float2(0.018000000,0.063000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,1.0,12.0));}{float2 a=float2(0.018000000,0.063000000),b=float2(0.104000000,0.018000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,2.0,12.0));}{float2 a=float2(-0.112000000,-0.065000000),b=float2(0.008000000,0.079000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,3.0,12.0));}{float2 a=float2(0.008000000,0.079000000),b=float2(0.092000000,-0.071000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,4.0,12.0));}{float2 a=float2(-0.104000000,0.029000000),b=float2(0.109000000,-0.017000000);float u=clamp(dot(uv-a,b-a)/dot(b-a,b-a),0.,1.);value=max(value,(1.-smoothstep(.00025,.00025+aa,segmentDistance(uv,a,b)))*peelFront(u,peel,5.0,12.0));}value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.096000000,0.029000000))))*peelFront(.5,peel,6.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.054000000,-0.062000000))))*peelFront(.5,peel,7.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.018000000,0.063000000))))*peelFront(.5,peel,8.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.086000000,0.027000000))))*peelFront(.5,peel,9.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(0.067000000,-0.026000000))))*peelFront(.5,peel,10.0,12.0));value=max(value,(1.-smoothstep(.00095,.0013+aa,length(uv-float2(-0.006000000,0.014000000))))*peelFront(.5,peel,11.0,12.0));return value;}
float centaurusCore(float2 uv){float v=0.;{float d=length(uv-float2(0.113217113,-0.030861515));v=max(v,exp(-pow(d/0.000758950,2.))+.15*exp(-pow(d/0.001897375,2.)));}{float d=length(uv-float2(0.112086759,-0.090000000));v=max(v,exp(-pow(d/0.000979000,2.))+.15*exp(-pow(d/0.002447500,2.)));}{float d=length(uv-float2(0.075998066,-0.006940213));v=max(v,exp(-pow(d/0.001072000,2.))+.15*exp(-pow(d/0.002680000,2.)));}{float d=length(uv-float2(0.054195062,-0.003618544));v=max(v,exp(-pow(d/0.000863500,2.))+.15*exp(-pow(d/0.002158750,2.)));}{float d=length(uv-float2(0.039264581,0.004964533));v=max(v,exp(-pow(d/0.001124500,2.))+.15*exp(-pow(d/0.002811250,2.)));}{float d=length(uv-float2(-0.004027620,0.087687683));v=max(v,exp(-pow(d/0.001040500,2.))+.15*exp(-pow(d/0.002601250,2.)));}{float d=length(uv-float2(-0.015601214,0.069484970));v=max(v,exp(-pow(d/0.000868000,2.))+.15*exp(-pow(d/0.002170000,2.)));}{float d=length(uv-float2(-0.025397853,-0.025473635));v=max(v,exp(-pow(d/0.001105000,2.))+.15*exp(-pow(d/0.002762500,2.)));}{float d=length(uv-float2(-0.036051514,0.054082552));v=max(v,exp(-pow(d/0.000942100,2.))+.15*exp(-pow(d/0.002355250,2.)));}{float d=length(uv-float2(-0.036175443,0.048773542));v=max(v,exp(-pow(d/0.000935500,2.))+.15*exp(-pow(d/0.002338750,2.)));}{float d=length(uv-float2(-0.042737237,0.016254244));v=max(v,exp(-pow(d/0.001067500,2.))+.15*exp(-pow(d/0.002668750,2.)));}{float d=length(uv-float2(-0.046215037,0.033037133));v=max(v,exp(-pow(d/0.000869500,2.))+.15*exp(-pow(d/0.002173750,2.)));}{float d=length(uv-float2(-0.051913852,-0.072122848));v=max(v,exp(-pow(d/0.001363000,2.))+.15*exp(-pow(d/0.003407500,2.)));}{float d=length(uv-float2(-0.055081084,0.090000000));v=max(v,exp(-pow(d/0.001142500,2.))+.15*exp(-pow(d/0.002856250,2.)));}{float d=length(uv-float2(-0.087012900,0.050907266));v=max(v,exp(-pow(d/0.001103500,2.))+.15*exp(-pow(d/0.002758750,2.)));}{float d=length(uv-float2(-0.091556157,-0.075236271));v=max(v,exp(-pow(d/0.001448500,2.))+.15*exp(-pow(d/0.003621250,2.)));}{float d=length(uv-float2(-0.113217113,0.051269489));v=max(v,exp(-pow(d/0.000983500,2.))+.15*exp(-pow(d/0.002458750,2.)));}return v;}
float2 project_uv(float3 p,float3 right,float3 up,float3 forward,float distance) {
 float3 r=p-float3(0.,0.,-.25);return float2(dot(r,right),dot(r,up))*distance/max(distance-dot(r,forward),.001);
}
[[visible]] void adopted_surface(realitykit::surface_parameters params) {
 float4 u=params.uniforms().custom_parameter();float d=clamp(u.x,.5,2.5),pa=clamp(u.y,0.,1.),pb=clamp(u.z,0.,1.);
 int packedFilter=int(floor(u.w)),filter=packedFilter%8;float opening=clamp(fract(u.w)*10.,0.,6.5);
 float2 packed=params.geometry().uv0();uint triangle=uint(floor(packed.x));float bx=fract(packed.x)*4.;float3 bary=float3(bx,packed.y,1.-bx-packed.y);
 float3 mask=float3(params.textures().custom().read(uint2(triangle,0)).rgb);
 float3 altitude=float3(params.textures().custom().read(uint2(triangle,1)).rgb);
 float3 native=params.geometry().model_position(),p=float3(native.x,-native.z,native.y);
 float4x4 mv=params.uniforms().model_to_view();float3 viewP=(mv*float4(native,1.)).xyz;
 // Match the expanding SwiftUI film in normalized screen coordinates, changing the actual pattern under it.
 if(packedFilter>=64){
  float4 clip=params.uniforms().view_to_projection()*float4(viewP,1.);
  float2 uv=clip.xy/clip.w*float2(.5,-.5)+.5;
  float extent=float(params.material_constants().roughness_scale());
  float formed=float(params.material_constants().metallic_scale());
  if(all(abs(uv-float2(.5,.46))<=extent)&&uv.y>=.46+extent-2.*extent*formed)filter=(packedFilter/8)%8;
 }
 float3x3 rot=float3x3(mv[0].xyz,mv[1].xyz,mv[2].xyz);float3 vn=normalize(transpose(rot)*normalize(-viewP));float3 V=normalize(float3(vn.x,-vn.z,vn.y));
 float3 n=normalize(cross(dfdx(p),dfdy(p)));if(dot(n,V)<0.)n=-n;
 float3 base=evalBlackBismuth(p,n,p+V,bary,mask,altitude,float3(0.),0.,float3(0.));
 float2 ua=project_uv(p,rightA,upA,forwardA,d),ub=project_uv(p,rightB,upB,forwardB,d),uc=project_uv(p,rightC,upC,forwardC,d);
 float a=patternA(ua,pa),b=patternB(ub,pb),star=patternStars(uc).x;
 float3 tint=filter==1?float3(.12,.72,1.):filter==2?float3(1.,.15,.27):filter==3?float3(.12,.75,.32):filter==4?float3(.95,.8,.2):float3(.68,.35,.96);
 float active=filter>0&&filter<6?1.:0.;float signal=max(a,max(b,star))*active;
 float facing=.35+.65*pow(abs(dot(n,V)),.65);float front=max(frontA(ua,pa),frontB(ub,pb))*active;
 float starGain=filter==5?4.:1.;float boost=u.y>1.5?1.:0.;
 float3 color=min(base+tint*(max(a,b)+star*starGain)*active*facing+float3(.72,.9,1.)*front*facing+float3(.58,.78,.86)*centaurusCore(uc)*active*(.4+.6*boost),float3(.97));
 float alpha=1.;if(opening<6.5){
  float scanZ=mix(.10,-.50,smoothstep(0.,4.2,opening));if(p.z<scanZ)discard_fragment();
  float radius=length(p-float3(0.,-.069090128,-.158703506))+sin(dot(p,float3(12.,9.,15.)))*.002;
  float travel=max(0.,opening-4.25),materialRadius=.1*travel+.24*travel*travel;
  float material=opening<4.25?0.:1.-smoothstep(materialRadius-.009,materialRadius+.009,radius);
  float3 wire=1.-smoothstep(float3(0.),fwidth(bary)*1.15,bary);wire*=mask;
  float laser=exp(-pow((p.z-scanZ)/.0028,2.));alpha=mix(max(max(wire.x,max(wire.y,wire.z))*.88,laser*.92),1.,material);
  color=mix(float3(.25,.78,.94)*(1.65+laser*2.2),color,material);
  color+=float3(.25,.78,.94)*(1.-smoothstep(.003,.018,abs(radius-materialRadius)))*step(4.25,opening)*.35;
 }
 if(alpha<.015)discard_fragment();
 params.surface().set_emissive_color(half3(color));params.surface().set_opacity(half(alpha));
}

// Adopted E01 cavity: same cold rock texture and boundary-to-wall accelerating color front.
constant float2 cavity_boundary[96]={float2(0.26017275,0.21829943),float2(0.25914505,0.20899792),float2(0.25804443,0.20630369),float2(0.26140270,0.20595315),float2(0.26709000,0.20595315),float2(0.28677354,0.21092754),float2(0.29967786,0.21132211),float2(0.30542928,0.21884068),float2(0.30602933,0.21884068),float2(0.30679129,0.21884068),float2(0.30792274,0.21884068),float2(0.30739331,0.21884068),float2(0.29944047,0.20808782),float2(0.29779413,0.19367426),float2(0.29857097,0.19392644),float2(0.29894730,0.19392644),float2(0.30082176,0.19539874),float2(0.29726639,0.19539874),float2(0.29785085,0.19539874),float2(0.29662379,0.19539874),float2(0.29945615,0.19539874),float2(0.29061678,0.18597556),float2(0.28630147,0.18492232),float2(0.28727255,0.18492232),float2(0.29084641,0.18492232),float2(0.28151775,0.18234917),float2(0.28385086,0.18234917),float2(0.28429281,0.18234917),float2(0.27884989,0.18132488),float2(0.29886784,0.19044173),float2(0.29734385,0.19044173),float2(0.29662133,0.19044173),float2(0.29477078,0.19044173),float2(0.29130829,0.19044173),float2(0.28052739,0.18798973),float2(0.28291153,0.19328491),float2(0.28217425,0.19496351),float2(0.28052262,0.19496351),float2(0.28114135,0.21063561),float2(0.27828189,0.21063561),float2(0.27660396,0.21063561),float2(0.27342668,0.21063561),float2(0.27385130,0.21606667),float2(0.26288425,0.21606667),float2(0.26218923,0.21836129),float2(0.26086121,0.21836129),float2(0.26034158,0.21836129),float2(0.25687421,0.21836129),float2(0.26413469,0.21836129),float2(0.25821855,0.21344997),float2(0.25697760,0.21344997),float2(0.26389857,0.21983796),float2(0.26122185,0.21983796),float2(0.25412361,0.21983796),float2(0.25336449,0.21983796),float2(0.25272584,0.21983796),float2(0.21965994,0.19896826),float2(0.21621107,0.19156877),float2(0.21104952,0.18901760),float2(0.21182382,0.18901760),float2(0.20328631,0.18901760),float2(0.21045281,0.19661647),float2(0.21325896,0.19661647),float2(0.21407440,0.19661647),float2(0.20680100,0.19661647),float2(0.20421792,0.19661647),float2(0.17745751,0.18110432),float2(0.17678592,0.18333116),float2(0.17541036,0.18333116),float2(0.17129296,0.18333116),float2(0.17110635,0.18333116),float2(0.17954393,0.18333116),float2(0.17985653,0.18736679),float2(0.18248729,0.18736679),float2(0.18324073,0.18736679),float2(0.18880343,0.18736679),float2(0.18653608,0.18736679),float2(0.18155260,0.17483720),float2(0.17854117,0.17483720),float2(0.17811936,0.18023427),float2(0.17854841,0.18023427),float2(0.19235591,0.19560813),float2(0.21537643,0.19560813),float2(0.22093808,0.19560813),float2(0.23093788,0.19710864),float2(0.23641713,0.20011462),float2(0.23512670,0.20011462),float2(0.23742759,0.20011462),float2(0.23740963,0.20011462),float2(0.24268756,0.20805383),float2(0.24979654,0.21693751),float2(0.24956943,0.22046527),float2(0.25235509,0.22046527),float2(0.25258358,0.22046527),float2(0.25617642,0.22046527),float2(0.25504709,0.22046527)};
[[visible]] void adopted_cavity(realitykit::surface_parameters params) {
 float3 np=params.geometry().model_position(),p=float3(np.x,-np.z,np.y);
 float2 uv=params.geometry().uv0();constexpr sampler s(coord::normalized,address::clamp_to_edge,filter::linear);
 float3 rock=float3(params.textures().custom().sample(s,float2(uv.x,1.-uv.y)).rgb);
 float r=length(p.xy),angle=atan2(p.y,p.x);if(angle<0.)angle+=6.283185307;
 float idx=angle*96./6.283185307;uint i=uint(floor(idx))%96;float2 b=mix(cavity_boundary[i],cavity_boundary[(i+1)%96],fract(idx));
 float speed=sqrt(max(0.,.01+.96*(b.x+.018))),arrival=4.25+(speed-.1)/.48;
 float distance=max(0.,r-b.y)+.65*max(0.,p.z+.36);arrival+=.06+(sqrt(max(0.,speed*speed+3.6*distance))-speed)/1.8;
 float time=params.uniforms().custom_parameter().x,age=time-arrival,fade=smoothstep(0.,.12,age);
 float3 n=normalize(cross(dfdx(p),dfdy(p)));float lit=.5+.5*abs(dot(n,normalize(float3(.4,-.7,1.))));
 float lum=dot(rock,float3(.2126,.7152,.0722));rock=mix(float3(lum),float3(.05,.10,.18),.35);
 float depth=mix(1.,.4,clamp(-p.z/.42,0.,1.)),contact=1.-.32*(1.-smoothstep(.17,.26,r))*smoothstep(.28,.36,-p.z);
 float3 dyed=mix(rock*lit*1.35*depth*contact,rock*lit*1.35*depth*contact*(float3(.08,.18,.28)*1.5+float3(.05,.10,.15)),.25);
 float front=exp(-pow((age-.04)/.06,2.));float3 color=mix(float3(lum)*.18,dyed,fade)+float3(.10,.28,.36)*front*.18;
 params.surface().set_emissive_color(half3(color));params.surface().set_opacity(half(time<4.25?0.:max(.12,fade*.95)));
}
