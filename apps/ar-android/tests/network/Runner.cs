using System;
using System.Collections.Generic;
using System.Reflection;
using System.Threading.Tasks;
using GameState;
using Network;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

static class Runner
{
    static int assertions;
    static void Check(bool condition,string name)
    {
        if (!condition) throw new Exception(name);
        assertions++;
    }
    static object Call(object target,string method,params object[] args)
        => target.GetType().GetMethod(method,BindingFlags.Instance|BindingFlags.NonPublic).Invoke(target,args);
    static void Set(object target,string field,object value)
        => target.GetType().GetField(field,BindingFlags.Instance|BindingFlags.NonPublic).SetValue(target,value);
    static object Get(object target,string field)
        => target.GetType().GetField(field,BindingFlags.Instance|BindingFlags.NonPublic).GetValue(target);
    static string Message(string type,object payload,string id="server",string session="s",string team="A",int version=1)
        => JsonConvert.SerializeObject(new { type, requestId=id, sessionId=session,teamId=team,stateVersion=version,payload });
    static void Sync(GameServerClient c,bool unlocked=true,bool revealed=false,int version=1)
        => c.FixtureReceive(Message("STATE_SYNC",new {assigned=true,phase="INTERFERENCE",interferenceCleared=true,finalPuzzleUnlocked=unlocked,coordinatesRevealed=revealed},version:version));
    static GameServerClient Client(List<JObject> sent)
    {
        var c=new GameServerClient();
        c.FixtureSend=json=> { sent.Add(JObject.Parse(json)); return Task.CompletedTask; };
        c.FixtureAuthenticate("s","A");
        return c;
    }
    static void Main()
    {
        try { Run(); Console.WriteLine($"PASS: {assertions} assertions (real clients + GamePhaseManager; no external network)"); }
        catch(Exception e) { Console.Error.WriteLine(e); Environment.ExitCode=1; }
    }
    static void Run()
    {
        var sent=new List<JObject>(); var c=Client(sent);
        c.SendFinalPuzzleCompletedAsync().GetAwaiter().GetResult();
        Check(sent.Count==0,"do not replay before first STATE_SYNC");
        Sync(c); c.Tick();
        Check(sent.Count==1,"first snapshot replays one final notice");
        string id=(string)sent[0]["requestId"];
        Sync(c); c.Tick(); c.SendFinalPuzzleCompletedAsync().GetAwaiter().GetResult();
        Check(sent.Count==1,"duplicate snapshot/tick/scan do not duplicate in-flight send");
        c.FixtureAuthenticate("s","A");
        Check(sent.Count==1,"reconnect awaits snapshot");
        Sync(c); c.Tick();
        Check(sent.Count==2 && (string)sent[1]["requestId"]==id,"reconnect preserves same requestId");
        c.FixtureReceive(Message("FINAL_PUZZLE_COMPLETED_RESULT",new {accepted=true},id)); c.Tick();
        Check(sent.Count==2,"acknowledged notice is removed");

        sent.Clear(); c=Client(sent);
        c.SendFinalPuzzleCompletedAsync().GetAwaiter().GetResult();
        Sync(c,revealed:true); c.Tick();
        Check(sent.Count==0,"snapshot accepted final state prevents replay");

        sent.Clear(); c=Client(sent);
        c.SendInterferenceRemovalPresentedAsync().GetAwaiter().GetResult();
        Sync(c,unlocked:false); c.Tick();
        Check(sent.Count==1,"interference notice reconciles after sync");
        id=(string)sent[0]["requestId"];
        Sync(c,unlocked:false); c.Tick();
        Check(sent.Count==1,"interference duplicate snapshot suppressed");
        c.FixtureAuthenticate("s","A"); Sync(c,unlocked:false); c.Tick();
        Check(sent.Count==2 && (string)sent[1]["requestId"]==id,"interference retry preserves requestId");
        c.FixtureReceive(Message("INTERFERENCE_REMOVAL_PRESENTED_RESULT",new {ok=true,finalPuzzleUnlocked=true},id)); c.Tick();
        Check(sent.Count==2,"interference response prunes notice");

        sent.Clear(); c=Client(sent); Sync(c); c.Tick();
        c.SendFinalPuzzleCompletedAsync().GetAwaiter().GetResult(); id=(string)sent[0]["requestId"];
        int rejected=0; c.FinalPuzzleCompletedResultReceived+=ok=> { if(!ok) rejected++; };
        c.FixtureReceive(Message("ERROR",new {code="INVALID_STATE",message="fixture",retryable=false},id)); c.Tick();
        Check(rejected==1 && sent.Count==1,"terminal error releases final latch exactly once");
        c.SendFinalPuzzleCompletedAsync().GetAwaiter().GetResult();
        Check(sent.Count==2 && (string)sent[1]["requestId"]!=id,"manual retry after rejection gets new requestId");

        sent.Clear(); c=Client(sent); Sync(c); c.Tick();
        c.SendFinalPuzzleCompletedAsync().GetAwaiter().GetResult(); id=(string)sent[0]["requestId"];
        c.FixtureReceive(Message("ERROR",new {code="TEMPORARY",message="fixture",retryable=true},id)); c.Tick();
        Check(sent.Count==1,"retryable error does not immediately duplicate send");
        var pending=Get(c,"pendingFinalPuzzleNotice");
        pending.GetType().GetField("retryAt").SetValue(pending,DateTime.MinValue);
        c.Tick();
        Check(sent.Count==2 && (string)sent[1]["requestId"]==id,"timeout retries the original logical operation");
        c.FixtureReceive(Message("FINAL_PUZZLE_COMPLETED_RESULT",new {accepted=true},"unrelated"));c.Tick();
        Check(Get(c,"pendingFinalPuzzleNotice")!=null,"unrelated response cannot acknowledge pending notice");
        Sync(c,version:5);c.Tick();
        c.FixtureReceive(Message("FINAL_PUZZLE_COMPLETED_RESULT",new {accepted=true},id,version:2));c.Tick();
        Check(Get(c,"pendingFinalPuzzleNotice")==null && c.LastStateVersion==5,"matching cached response acknowledges notice without rolling state version back");

        sent.Clear(); c=Client(sent); Sync(c);c.Tick();
        c.FixtureSend=json=> { sent.Add(JObject.Parse(json));throw new InvalidOperationException("fixture send failure"); };
        c.SendFinalPuzzleCompletedAsync().GetAwaiter().GetResult();
        Check(Get(c,"pendingFinalPuzzleNotice")!=null,"send exception retains pending notice");
        c.FixtureSend=json=> {sent.Add(JObject.Parse(json));return Task.CompletedTask;};
        c.FixtureAuthenticate("s","A");Sync(c);c.Tick();
        Check(sent.Count==2 && (string)sent[0]["requestId"]==(string)sent[1]["requestId"],"send failure recovers with same ID after resync");
        c.DisconnectAsync().GetAwaiter().GetResult();Call(c,"ScheduleReconnect");c.Tick();
        Check(!(bool)Get(c,"reconnectEnabled") && c.State==WebSocketConnectionState.Disconnected,"explicit disconnect suppresses automatic reconnect");
        Check((DateTime)Get(c,"reconnectAt")==DateTime.MaxValue,"explicit disconnect cancels backoff");

        sent.Clear(); c=Client(sent); Sync(c); c.Tick();
        c.SendFinalPuzzleCompletedAsync().GetAwaiter().GetResult();
        c.FixtureAuthenticate("other","B"); Sync(c); c.Tick();
        Check(sent.Count==1,"new session discards pending operation from old session");
        int updates=0; c.StateSyncReceived+=(s,v)=>updates++;
        c.FixtureReceive(Message("STATE_SYNC",new {assigned=true},session:"s",team:"A",version:900));c.Tick();
        Check(updates==0 && c.LastStateVersion==-1,"foreign session cannot advance state version");
        c.FixtureQueueReceive(Message("STATE_SYNC",new {assigned=true},session:"other",team:"B"));
        c.FixtureAuthenticate("next","C");c.Tick();
        Check(updates==0,"queued packets from old socket are dropped");

        // Real GamePhaseManager handlers, with only its visual/gameplay dependency stubbed.
        var phase=new GamePhaseManager(); var gm=new GameManagerScript(); gm.PhaseManager=phase;
        Set(phase,"gameManager",gm);
        var game=phase.Client; game.FixtureSend=json=>Task.CompletedTask; game.FixtureAuthenticate("s","A");
        gm.CurrentState=new ArGameState {Assigned=true,SessionId="s",TeamId="A",FinalPuzzleStep=2,CurrentFilter=MarkerFilter.Red,InterferenceRemovalPresented=true};
        Call(phase,"OnClientHelloResult",true,"s","A");
        Check(gm.ResetCount==0 && phase.SessionId=="s","same HELLO preserves local game and remembers assigned session");
        var snapshot=new StateSyncPayload {assigned=true,phase="INTERFERENCE",interferenceCleared=true,finalPuzzleUnlocked=true};
        Call(phase,"OnStateSync",snapshot,7);
        Check(gm.CurrentState.FinalPuzzleStep==2 && gm.CurrentState.CurrentFilter==MarkerFilter.Red && gm.CurrentState.InterferenceRemovalPresented,"same-session snapshot preserves step/filter/removal display");
        Call(phase,"OnClientHelloResult",true,"other","B");
        Check(gm.ResetCount==1 && gm.CurrentState.FinalPuzzleStep==0 && gm.CurrentState.CurrentFilter==MarkerFilter.None,"new team resets local state");
        game.FixtureAuthenticate("other","B");
        gm.CurrentState.FinalPuzzleStep=2;gm.CurrentState.CurrentFilter=MarkerFilter.Blue;
        snapshot.assigned=false;Call(phase,"OnStateSync",snapshot,8);
        Check(gm.CurrentState.FinalPuzzleStep==0 && gm.CurrentState.CurrentFilter==MarkerFilter.None,"unassigned snapshot clears local filter and step");

        // Real management status logic: a TCP connection alone must not report CONNECTED.
        sent.Clear(); c=Client(new List<JObject>());
        var d=new DeviceControlClient(); d.FixtureSend=json=> {sent.Add(JObject.Parse(json));return Task.CompletedTask;};
        d.BindGameServerClient(c); Set(d,"authenticated",true);Set(d,"isConnected",true);
        var assignment=new ArSessionAssignmentSetPayload {sessionId="s",teamId="A",switchId="switch",assignmentVersion=1};
        Call(d,"OnSessionAssignmentReceived",assignment);
        Check(sent.Count==0,"assignment does not report CONNECTED before initial snapshot");
        Sync(c);c.Tick();
        Check(sent.Count==1 && (string)sent[0]["payload"]["status"]=="CONNECTED","snapshot authorizes CONNECTED report");
        Call(d,"OnSessionAssignmentReceived",assignment);
        Check(c.State==WebSocketConnectionState.Authenticated,"duplicate assignment preserves socket");
        Check(DeviceControlClient.BuildManagementUrl("wss://example.test/ws?sessionId=old")=="wss://example.test/ws/device-control","management endpoint derived from game URL");
        Check(GameServerClient.BuildConnectionUrl("wss://example.test/ws?sessionId=old&teamId=A","new","B").Contains("sessionId=new&teamId=B"),"assignment replaces URL query");

        UnityEngine.MonoBehaviour.Objects[typeof(GamePhaseManager)]=phase;
        UnityEngine.PlayerPrefs.SetInt("gameServer.manualConfigured",1);
        Set(phase,"serverBaseUrl","wss://operator.test/ws");Set(phase,"clientId","operator-device");Set(phase,"deviceToken","fixture-only");
        Call(d,"LoadDeviceSettings");
        Check((string)Get(d,"managementUrl")=="wss://operator.test/ws/device-control" && (string)Get(d,"clientId")=="operator-device","manual game setup takes priority for management on startup");
        Check((string)Get(d,"deviceToken")==phase.DeviceToken,"management uses operator credential without separate reentry");
        UnityEngine.MonoBehaviour.Objects[typeof(DeviceControlClient)]=d;
        phase.BeginPresentationPreview();
        Check(phase.IsPresentationPreview && game.State==WebSocketConnectionState.Disconnected,"presentation preview disconnects real game transport");
        Check(!d.IsManagementConnected,"presentation preview disconnects management transport");
        Call(phase,"OnLocalInterferenceRemovalPresented");Call(phase,"OnLocalFinalPuzzleCompleted");
        Check(Get(game,"pendingFinalPuzzleNotice")==null && Get(game,"pendingInterferenceRemovalNotice")==null,"preview notices never enter server outbox");
        d.Disconnect();c.Dispose();game.Dispose();

        // Startup must ignore legacy session settings and wait for management.
        UnityEngine.MonoBehaviour.Objects.Clear();
        UnityEngine.PlayerPrefs.SetInt("gameServer.manualConfigured",1);
        UnityEngine.PlayerPrefs.SetString("gameServer.sessionId","old-persisted-session");
        UnityEngine.PlayerPrefs.SetString("gameServer.clientId","registered-client");
        UnityEngine.PlayerPrefs.SetString("gameServer.teamId","A");
        UnityEngine.PlayerPrefs.SetString("gameServer.serverBaseUrl","wss://fixture.test/ws");
        UnityEngine.PlayerPrefs.SetString("gameServer.deviceToken","fixture-token");
        var startup=new GamePhaseManager();Set(startup,"sessionId","old-scene-session");
        int gameConnects=0;string[] lastConnect=null;
        startup.Client.FixtureConnect=(url,s,t,id,version,token)=>{gameConnects++;lastConnect=new[]{url,s,t,id,version,token};};
        startup.LoadConnectionSettings();Call(startup,"Start");
        Check(startup.SessionId=="" && gameConnects==0,"startup ignores saved session and opens no game socket");

        UnityEngine.PlayerPrefs.SetInt("gameServer.manualConfigured",0);
        UnityEngine.PlayerPrefs.SetString("deviceControl.clientId","legacy-registered");
        UnityEngine.PlayerPrefs.SetString("deviceControl.slot","B");
        UnityEngine.PlayerPrefs.SetString("deviceControl.token","legacy-token");
        UnityEngine.MonoBehaviour.Objects[typeof(GamePhaseManager)]=startup;
        var legacyManagement=new DeviceControlClient();Call(legacyManagement,"LoadDeviceSettings");
        Check(startup.ClientId=="legacy-registered" && startup.TeamId=="B" && startup.DeviceToken=="legacy-token",
              "legacy management identity is also shown by game settings");
        UnityEngine.MonoBehaviour.Objects.Clear();

        var startupGm=new GameManagerScript {PhaseManager=startup};startup.Init(startupGm);
        startup.Client.FixtureAuthenticate("old-session","A");
        startup.Client.SendFinalPuzzleCompletedAsync().GetAwaiter().GetResult();
        startupGm.CurrentState=new ArGameState {Assigned=true,SessionId="old-session",TeamId="A"};
        startup.ApplyManualSettings("","registered-client","A","wss://fixture.test/ws","fixture-token");
        Check(startup.Client.State==WebSocketConnectionState.Disconnected && startup.Client.SessionId==null &&
              !startupGm.CurrentState.Assigned && Get(startup.Client,"pendingFinalPuzzleNotice")==null,
              "empty manual session disconnects and clears old assignment and pending operations");
        Check(gameConnects==0,"empty manual session does not open a game socket");

        var management=new DeviceControlClient();
        var reports=new List<JObject>();management.FixtureSend=json=>{reports.Add(JObject.Parse(json));return Task.CompletedTask;};
        Set(management,"gameManager",startupGm);Set(management,"clientId","management-identity");
        Set(management,"deviceToken","management-token");Set(management,"slot","A");
        Set(management,"authenticated",true);Set(management,"isConnected",true);
        management.BindGameServerClient(startup.Client);
        startup.Client.FixtureConnect=(url,s,t,id,version,token)=>{gameConnects++;lastConnect=new[]{url,s,t,id,version,token};startup.Client.FixtureAuthenticate(s,t);};
        var newAssignment=new ArSessionAssignmentSetPayload {sessionId="server-session",teamId="A",switchId="new-switch",assignmentVersion=1};
        Call(management,"OnSessionAssignmentReceived",newAssignment);
        Check(gameConnects==1 && lastConnect[0]=="wss://fixture.test/ws" && lastConnect[1]=="server-session" &&
              lastConnect[2]=="A" && lastConnect[3]=="management-identity" && lastConnect[5]=="management-token",
              "first assignment connects using the authenticated management identity");
        Call(management,"OnSessionAssignmentReceived",newAssignment);
        Check(gameConnects==1,"duplicate assignment preserves the active game connection");
        Call(management,"OnSessionAssignmentReceived",new ArSessionAssignmentSetPayload {sessionId="conflict",teamId="A",switchId="other",assignmentVersion=1});
        Check(gameConnects==1 && management.CurrentAssignment.sessionId=="server-session","same-version conflicting assignment is ignored");
        startup.Client.FixtureAuthenticate("foreign-session","A");management.ReconnectGameIfAssigned();
        Check(gameConnects==2 && lastConnect[1]=="server-session","resume switches a mismatched game connection to the authoritative assignment");
        Call(management,"OnSessionAssignmentReceived",new ArSessionAssignmentSetPayload {sessionId="wrong-slot",teamId="B",switchId="next",assignmentVersion=2});
        Check(gameConnects==2 && startup.Client.State==WebSocketConnectionState.Disconnected &&
              reports.Count==1 && (string)reports[0]["payload"]["status"]=="FAILED" &&
              (string)reports[0]["payload"]["errorCode"]=="ASSIGNMENT_MISMATCH",
              "wrong team slot disconnects and reports the mismatch");
        startup.ApplyManualSettings("operator-session","operator-id","A","wss://manual.test/ws","operator-token");
        Check(gameConnects==3 && lastConnect[1]=="operator-session" && lastConnect[3]=="operator-id",
              "an explicitly entered session still permits a temporary direct connection");
        management.Disconnect();startup.Client.Dispose();
    }
}
