using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
namespace UnityEngine.Scripting { public class PreserveAttribute:Attribute {} }
namespace UnityEngine {
 public static class Debug {public static void LogWarning(object s){}}

 public class HeaderAttribute:Attribute {public HeaderAttribute(string x){}} public class TooltipAttribute:Attribute{public TooltipAttribute(string x){}} public class SerializeField:Attribute{}
 public class Object {public static object Found;public static T FindAnyObjectByType<T>() where T:class=>Found as T;public static void Destroy(object o){}}
 public class Transform {public Vector3 position;}
 public class MonoBehaviour:Object {
  public GameObject gameObject=new GameObject();
  public bool isActiveAndEnabled=true;
  public Transform transform=new Transform();public readonly List<Coroutine> Running=new List<Coroutine>();
  public Coroutine StartCoroutine(IEnumerator e){var c=new Coroutine{e=e};if(e.MoveNext())Running.Add(c);return c;}
  public void StopCoroutine(Coroutine c)=>Running.Remove(c);
  public void Advance(float delta){Time.deltaTime=delta;foreach(var c in Running.ToArray())if(!c.e.MoveNext())Running.Remove(c);}
 }
 public class GameObject {public string name="fixture";}
 public class AndroidJavaObject:IDisposable {public AndroidJavaObject(params object[] args){} public void Call(string method,params object[] args){} public T GetStatic<T>(string field)=>default(T);public void Dispose(){}}
 public class AndroidJavaClass:AndroidJavaObject {public AndroidJavaClass(string name){}}
 public class Coroutine {public IEnumerator e;}
 public class MeshRenderer {public Material material=new Material();public Material sharedMaterial=>material;public Bounds bounds=new Bounds();}
 public struct Bounds {public Vector3 center;}
 public class Material {readonly Dictionary<int,float> f=new Dictionary<int,float>();public void SetFloat(int p,float v)=>f[p]=v;public float GetFloat(int p)=>f.TryGetValue(p,out var v)?v:0;public void SetVector(int p,Vector4 v){}}
 public static class Shader {static readonly Dictionary<string,int> ids=new Dictionary<string,int>();public static int PropertyToID(string s){if(!ids.ContainsKey(s))ids[s]=ids.Count+1;return ids[s];}}
 public struct Vector3 {public float x,y,z;public Vector3(float a,float b,float c){x=a;y=b;z=c;}}
 public struct Vector4 {public Vector4(float a,float b,float c,float d){}}
 public class Camera {public static Camera main=new Camera();public Vector3 WorldToViewportPoint(Vector3 x)=>new Vector3(0.5f,0.5f,1);}
 public static class Application {public static bool isPlaying=false;}
 public static class Time {public static float deltaTime=0.02f;public static float unscaledTime=0f;}
 public struct Color {public Color(float a,float b,float c){}}
 public enum ParticleSystemStopBehavior {StopEmittingAndClear, StopEmitting}
 public class ParticleSystem {public int Plays;public class MainModule{public MinMaxGradient startColor;}public MainModule main=new MainModule();public struct MinMaxGradient{public MinMaxGradient(Color a,Color b){}}public void Play()=>Plays++;public void Stop(){}public void Stop(bool children,ParticleSystemStopBehavior mode){}}
 public static class Mathf {public const float PI=(float)Math.PI;public static float Clamp01(float f)=>Math.Max(0,Math.Min(1,f));public static float Abs(float f)=>Math.Abs(f);public static float Min(float a,float b)=>Math.Min(a,b);public static float Max(float a,float b)=>Math.Max(a,b);public static float Exp(float f)=>(float)Math.Exp(f);public static float Sin(float f)=>(float)Math.Sin(f);public static float Lerp(float a,float b,float t)=>a+(b-a)*Clamp01(t);public static int RoundToInt(float f)=>(int)Math.Round(f);public static int Clamp(int a,int b,int c)=>Math.Max(b,Math.Min(c,a));public static float Clamp(float a,float b,float c)=>Math.Max(b,Math.Min(c,a));}
}
public class GameManagerScript {
 public GameState.ArGameState CurrentState=new GameState.ArGameState();public event Action<double> StopWaveStarted;public event Action StopWaveCompleted;
 public struct Measurement{public float AzimuthDeg;}
 public bool TryGetAngleMeasurement(out Measurement m,UnityEngine.Camera c){m=new Measurement();return false;}
 public void Fire()=>StopWaveStarted?.Invoke(0);
}

public class ButtonGamePhaseManager { public bool IsStaffModeActive; }
public static class AdoptedPeelParticles {
 public static bool Prepare(UnityEngine.ParticleSystem system)=>false;
 public static int Apply(UnityEngine.ParticleSystem system,UnityEngine.Transform root,int step,float fraction,float distance)=>0;
}
