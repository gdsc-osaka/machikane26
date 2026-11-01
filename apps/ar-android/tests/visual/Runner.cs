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
 var hud=new AdoptedStopWaveHud();var messages=new System.Collections.Generic.List<string>();
 Action<string> collect=json=>messages.Add(json);AdoptedStopWaveHud.PreviewStateChanged+=collect;
 hud.Initialize();hud.Play(6.5);
 Check(messages.Count==1 && messages[0].Contains("6.5"),"bundled player receives elapsed time for seeking");
 hud.HoldEnd();hud.HoldEnd();
 Check(messages.Count==2 && messages[1].Contains("15"),"completed HUD receives the end only once so particles can decay");
 hud.Hide();Check(messages[2].Contains("false"),"reset hides bundled HUD");
 hud.Play(2,12.5);Check(messages[3].Contains("\"duration\":12.5"),"HUD receives actual server presentation duration");
 hud.HoldEnd(12.5);Check(messages[4].Contains("\"elapsed\":12.5"),"completion uses the same server end without changing timing policy");
 AdoptedStopWaveHud.PreviewStateChanged-=collect;

 var renderer=new MeshRenderer();var p=new UnknownSubstancePresenter();var gm=new GameManagerScript();UnityEngine.Object.Found=gm;
 Set(p,"bismuthRenderer",renderer);
 var state=new ArGameState{Assigned=true,SessionId="s",TeamId="A",CurrentFilter=MarkerFilter.Red};gm.CurrentState=state;p.ApplyState(state);p.SetObservationAngles(210,3,true);Frames(p,75);
 Check(Math.Abs(F(renderer,"_SubstanceProjectorDistance")-1.1f)<0.001f,"default projection distance is 1.1 m");
 foreach(var distance in new[]{0.8f,1.1f,1.5f}) {p.SetObservationDistance(distance);Check(Math.Abs(F(renderer,"_SubstanceProjectorDistance")-distance)<0.001f,"projection follows valid floor-origin distance");}
 p.SetObservationDistance(0.1f);Check(Math.Abs(F(renderer,"_SubstanceProjectorDistance")-0.5f)<0.001f,"near distance clamps to 0.5 m");
 p.SetObservationDistance(3f);Check(Math.Abs(F(renderer,"_SubstanceProjectorDistance")-2.5f)<0.001f,"far distance clamps to 2.5 m");
 p.SetObservationDistance(float.NaN);Check(Math.Abs(F(renderer,"_SubstanceProjectorDistance")-1.1f)<0.001f,"invalid distance falls back to 1.1 m");
 Check(F(renderer,"_YawA")==90 && F(renderer,"_YawB")==135 && F(renderer,"_YawC")==210 && F(renderer,"_ElevationDeg")==45,"distance changes do not rotate the projectors");
 Check(F(renderer,"_HotGlow")>0.99f,"RED 210 glows regardless of elevation");
 foreach(var entry in new[]{(MarkerFilter.Blue,1f),(MarkerFilter.Red,2f),(MarkerFilter.Green,3f),(MarkerFilter.Yellow,4f),(MarkerFilter.Purple,5f)}) {
  state.CurrentFilter=entry.Item1;p.ApplyState(state);Check(F(renderer,"_FilterMode")==entry.Item2,"filter uses the adopted iOS material index");
 }
 p.SetOpticalFilm(MarkerFilter.Green,0.13f,0.6f);
 Check(F(renderer,"_IncomingFilter")==3 && Math.Abs(F(renderer,"_FilmExtent")-0.13f)<0.001f && Math.Abs(F(renderer,"_FilmFill")-0.6f)<0.001f,"forming film drives the material region");
 p.SetOpticalFilm(null,0,0);Check(F(renderer,"_IncomingFilter")==-1,"ending the film restores the selected filter");
 state.CurrentFilter=MarkerFilter.Red;p.ApplyState(state);
 var cavity=new MeshRenderer();Set(p,"cavityMaterial",cavity.material);Set(p,"openingElapsed",0f);Frames(p,10);
 Check(F(renderer,"_OpeningTime")>0 && Math.Abs(F(renderer,"_OpeningTime")-F(cavity,"_OpeningTime"))<0.001f,"mineral and cavity share the opening timeline");
 state.Phase=GamePhase.Interference;p.ApplyState(state);Frames(p,10);
 Check(F(renderer,"_OfflineMode")==1 && F(renderer,"_EffectTime")>0 && F(cavity,"_EffectTime")==F(renderer,"_EffectTime"),"interference advances on both surfaces");
 state.Phase=GamePhase.None;p.ApplyState(state);
 p.SetObservationAngles(180,45,true);Frames(p,100);Check(F(renderer,"_HotGlow")<0.01f,"wrong bearing fades glow out");
 state.FinalPuzzleUnlocked=true;state.FinalPuzzleStep=2;state.CurrentFilter=MarkerFilter.Purple;p.ApplyState(state);Frames(p,120);
 Check(F(renderer,"_Step3Progress")==0,"65 percent does not pre-ignite final stars");
 state.FinalPuzzleStep=3;state.CoordinatesRevealed=true;p.ApplyState(state);
 Check(F(renderer,"_OfflineMode")==6,"Step3 ignition is not overwritten by identification");
 p.ApplyState(state);Frames(p,40);Check(F(renderer,"_OfflineMode")==6 && F(renderer,"_Step3Progress")>0 && F(renderer,"_Step3Progress")<0.5f,"repeated state cannot skip ignition timeline");
 Frames(p,135);Check(F(renderer,"_OfflineMode")==4 && F(renderer,"_ConstellationEmission")==1,"identification follows completed ignition without blank");
 gm.Fire();Frames(p,20);Check(F(renderer,"_ConstellationEmission")==0 && F(renderer,"_Step3Progress")==0 && F(renderer,"_OfflineMode")==7,"HUD handover extinguishes the chart without whitening the mineral");
 p.ApplyState(state);Check(F(renderer,"_ConstellationEmission")==0,"snapshot cannot resurrect chart behind HUD");
 state.SessionId="new";state.FinalPuzzleUnlocked=false;state.FinalPuzzleStep=0;state.CoordinatesRevealed=false;p.ApplyState(state);Frames(p,160);
 Check(F(renderer,"_OfflineMode")==0 && F(renderer,"_ConstellationEmission")==0,"new session cancels old visual timelines");
 var restored=new UnknownSubstancePresenter();var r=new MeshRenderer();Set(restored,"bismuthRenderer",r);state.FinalPuzzleUnlocked=true;state.FinalPuzzleStep=2;restored.ApplyState(state);
 Check(restored.Running.Count==0 && F(r,"_PeelA")==1 && F(r,"_PeelB")==1,"initial snapshot restores peeled layers without replay");
 var inactive=new UnknownSubstancePresenter();var inactiveRenderer=new MeshRenderer();Set(inactive,"bismuthRenderer",inactiveRenderer);
 Application.isPlaying=true;inactive.isActiveAndEnabled=false;
 state.FinalPuzzleStep=1;inactive.ApplyState(state);state.FinalPuzzleStep=2;inactive.ApplyState(state);
 Check(inactive.Running.Count==0 && F(inactiveRenderer,"_PeelA")==0,"inactive marker defers visual state and starts no coroutines");
 inactive.isActiveAndEnabled=true;inactive.GetType().GetMethod("OnEnable",BindingFlags.NonPublic|BindingFlags.Instance).Invoke(inactive,null);
 Check(inactive.Running.Count==0 && F(inactiveRenderer,"_PeelA")==1 && F(inactiveRenderer,"_PeelB")==1,"reactivated marker restores the latest snapshot without replay");
 Application.isPlaying=false;
 }
}
