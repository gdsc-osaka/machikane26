using System;
using System.Reflection;
using UnityEngine;
using GameState;
static class Runner {
 static int count;
 static void Check(bool x,string why){if(!x)throw new Exception(why);count++;}
 static void Set(object o,string name,object value)=>o.GetType().GetField(name,BindingFlags.NonPublic|BindingFlags.Instance).SetValue(o,value);
 static void Update(UnknownSubstancePresenter p)=>p.GetType().GetMethod("Update",BindingFlags.NonPublic|BindingFlags.Instance).Invoke(p,null);
 static float F(MeshRenderer r,string property)=>r.material.GetFloat(Shader.PropertyToID(property));
 static void Frames(UnknownSubstancePresenter p,int n){for(int i=0;i<n;i++){p.Advance(0.02f);Update(p);}}
 static void Main(){try{Run();Console.WriteLine($"PASS: {count} visual presenter assertions (real presenter; Unity boundaries stubbed)");}catch(Exception e){Console.Error.WriteLine(e);Environment.ExitCode=1;}}
 static void Run(){
 var renderer=new MeshRenderer();var p=new UnknownSubstancePresenter();var gm=new GameManagerScript();UnityEngine.Object.Found=gm;
 Set(p,"bismuthRenderer",renderer);
 var state=new ArGameState{Assigned=true,SessionId="s",TeamId="A",CurrentFilter=MarkerFilter.Red};gm.CurrentState=state;p.ApplyState(state);p.SetObservationAngles(210,3,true);Frames(p,75);
 Check(F(renderer,"_HotGlow")>0.99f,"RED 210 glows regardless of elevation");
 p.SetObservationAngles(180,45,true);Frames(p,100);Check(F(renderer,"_HotGlow")<0.01f,"wrong bearing fades glow out");
 state.FinalPuzzleUnlocked=true;state.FinalPuzzleStep=2;state.CurrentFilter=MarkerFilter.Purple;p.ApplyState(state);Frames(p,120);
 Check(F(renderer,"_Step3Progress")==0,"65 percent does not pre-ignite final stars");
 state.FinalPuzzleStep=3;state.CoordinatesRevealed=true;p.ApplyState(state);
 Check(F(renderer,"_OfflineMode")==6,"Step3 ignition is not overwritten by identification");
 p.ApplyState(state);Frames(p,40);Check(F(renderer,"_OfflineMode")==6 && F(renderer,"_Step3Progress")>0 && F(renderer,"_Step3Progress")<0.5f,"repeated state cannot skip ignition timeline");
 Frames(p,105);Check(F(renderer,"_OfflineMode")==4 && F(renderer,"_ConstellationEmission")==1,"identification follows completed ignition without blank");
 gm.Fire();Frames(p,20);Check(F(renderer,"_ConstellationEmission")==0 && F(renderer,"_Step3Progress")==0,"HUD handover extinguishes costly chart emission");
 p.ApplyState(state);Check(F(renderer,"_ConstellationEmission")==0,"snapshot cannot resurrect chart behind HUD");
 state.SessionId="new";state.FinalPuzzleUnlocked=false;state.FinalPuzzleStep=0;state.CoordinatesRevealed=false;p.ApplyState(state);Frames(p,160);
 Check(F(renderer,"_OfflineMode")==0 && F(renderer,"_StopWaveAbsorption")==0,"new session cancels old visual timelines");
 var restored=new UnknownSubstancePresenter();var r=new MeshRenderer();Set(restored,"bismuthRenderer",r);state.FinalPuzzleUnlocked=true;state.FinalPuzzleStep=2;restored.ApplyState(state);
 Check(restored.Running.Count==0 && F(r,"_PeelA")==1 && F(r,"_PeelB")==1,"initial snapshot restores peeled layers without replay");
 }
}
