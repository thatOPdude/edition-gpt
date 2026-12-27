using System;
using System.IO;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;
using System.Runtime.InteropServices;

[StructLayout(LayoutKind.Sequential)]
public struct Rect {public int l,t,r,b;}
[ComImport,Guid("b96d755e-0319-4e92-a296-23436f46a1fc"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface Env {
 void Create(IntPtr window,ControllerReady ready);
}
[ComImport,Guid("4d00c0d1-9434-4eb6-8078-8697a560334f"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface Controller {
 void GetVisible(); void Visible(int visible); void GetBounds(); void Bounds(Rect r);
 void ReadZoom(out double factor);void SetZoom(double factor);void f6();void f7();void f8();void Focus(int reason);
 void f10();void f11();void f12();void f13();void f14();void f15();void f16();void f17();void f18();void f19();
 void Moved();void Close();void GetBrowser(out Browser browser);
}
[ComImport,Guid("76eceacb-0462-4d94-ac83-423a6793775e"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface Browser {
 void Settings(out BrowserSettings settings);void f1();void Navigate([MarshalAs(UnmanagedType.LPWStr)] string url);
 void f3();void f4();void f5();void f6();void f7();void f8();void f9();
 void f10();void f11();void f12();void f13();void f14();void f15();void f16();void f17();void f18();void f19();
 void f20();void f21();void f22();void f23();void f24();void f25();void f26();void f27();void f28();void f29();
 void Post([MarshalAs(UnmanagedType.LPWStr)] string s);
 void Listen(Received handler,out long cookie);
}
[ComImport,Guid("e562e4f0-d7fa-43ac-8d71-c05150499f00"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface BrowserSettings {
 void f0();void f1();void f2();void f3();void f4();void f5();void f6();void f7();
 void f8();void f9();void f10();void f11();void f12();void f13();void f14();
 void EnableZoom(int enabled);
}
[ComImport,Guid("0f99a40c-e962-4207-9e92-e3d542eff849"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface WebEvent {
 void Source([MarshalAs(UnmanagedType.LPWStr)] out string url);
 void f1();void Text([MarshalAs(UnmanagedType.LPWStr)] out string value);
}
[ComVisible(true),Guid("4e8a3389-c9d8-4bd2-b6b5-124fee6cc14d"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface EnvReady {[PreserveSig]int Invoke(int code,Env env);}
[ComVisible(true),Guid("6c4819f3-c9b7-4260-8127-c9f5bde7f68c"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface ControllerReady {[PreserveSig]int Invoke(int code,Controller ctl);}
[ComVisible(true),Guid("57213f19-00e6-49fa-8e07-898ea01ecbd2"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface Received {[PreserveSig]int Invoke(Browser browser,WebEvent message);}

[ComVisible(true),ClassInterface(ClassInterfaceType.None)]
public class Studio : Form,EnvReady,ControllerReady,Received {
 [DllImport("WebView2Loader.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
 static extern int CreateCoreWebView2EnvironmentWithOptions(string exe,string data,IntPtr opts,EnvReady ready);
 [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h,int m,IntPtr w,IntPtr l);
 [DllImport("user32.dll")] static extern bool ReleaseCapture();
 [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int cmd);
 [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
 [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
 string url,dir;bool test,ready,closing; Controller controller;Browser web;Env environment;
 long lastDown; Point lastPoint; Rectangle normalSize,minimizedBounds;
 public Studio(string url,string dir,bool test){
  this.url=url;this.dir=dir;this.test=test;
  Text="Edition GPT";Icon=new Icon(@"Source\Edition.ico");BackColor=Color.FromArgb(21,23,26);
  MinimumSize=new Size(820,575);StartPosition=FormStartPosition.CenterScreen;
  var area=Screen.PrimaryScreen.WorkingArea;
  Size=new Size(Math.Min(1360,area.Width),Math.Min(850,area.Height));
  if(test){StartPosition=FormStartPosition.Manual;Opacity=0;Location=new Point(-16000,-16000);Size=new Size(1280,760);ShowInTaskbar=false;}
 }
 protected override bool ShowWithoutActivation{get{return test;}}
 protected override void WndProc(ref Message m){
  if(m.Msg==0x83 && m.WParam!=IntPtr.Zero){m.Result=IntPtr.Zero;return;}
  if(m.Msg==0x84&&WindowState==FormWindowState.Normal){
   int p=unchecked((int)m.LParam.ToInt64());
   Point pt=PointToClient(new Point((short)p,(short)(p>>16)));
   bool left=pt.X<6,right=pt.X>=ClientSize.Width-6,top=pt.Y<6,bottom=pt.Y>=ClientSize.Height-6;
   int h=top?(left?13:right?14:12):bottom?(left?16:right?17:15):left?10:right?11:0;
   if(h>0){m.Result=new IntPtr(h);return;}
  }
  base.WndProc(ref m);
 }
 protected override void OnShown(EventArgs e){
  base.OnShown(e);
  File.WriteAllText(Path.Combine(dir,"window.txt"),Handle.ToInt64().ToString());
  try{
   if(test)Environment.SetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS","--remote-debugging-port=0 --mute-audio");
   Marshal.ThrowExceptionForHR(CreateCoreWebView2EnvironmentWithOptions(null,Path.Combine(dir,"Web"),IntPtr.Zero,this));
  }catch(Exception ex){Fail(ex);}
 }
 void Fail(Exception ex){
  File.AppendAllText(Path.Combine(dir,"desktop.log"),ex.ToString()+"\r\n");
  if(!test)MessageBox.Show(this,ex.Message,"Edition GPT");
  closing=true;BeginInvoke(new Action(Close));
 }
 int EnvReady.Invoke(int code,Env env){
  try{Marshal.ThrowExceptionForHR(code);environment=env;environment.Create(Handle,this);}catch(Exception ex){Fail(ex);}return 0;
 }
 int ControllerReady.Invoke(int code,Controller ctl){
  try{
   Marshal.ThrowExceptionForHR(code);controller=ctl;controller.GetBrowser(out web);
   BrowserSettings settings;web.Settings(out settings);settings.EnableZoom(0);controller.SetZoom(1.0);
   long cookie;web.Listen(this,out cookie);Fit();controller.Visible(1);web.Navigate(url);
  }catch(Exception ex){Fail(ex);}return 0;
 }
 int Received.Invoke(Browser sender,WebEvent ev){
  string source,cmd;ev.Source(out source);
  if(source!=url)return 0;
  ev.Text(out cmd);
  BeginInvoke(new Action(delegate{Command(cmd);}));
  return 0;
 }
 void Command(string cmd){
  if(IsDisposed||closing)return;
  switch(cmd){
   case "ready":controller.SetZoom(1.0);ready=true;Fit();break;
   case "min":if(WindowState==FormWindowState.Normal)minimizedBounds=Bounds;ShowWindow(Handle,6);break;
   case "max":Toggle();break;
   case "close":closing=true;Close();break;
   case "drag":
    long now=DateTime.UtcNow.Ticks/10000;Point p=Cursor.Position;
    if(now-lastDown<SystemInformation.DoubleClickTime&&Math.Abs(lastPoint.X-p.X)<6&&Math.Abs(lastPoint.Y-p.Y)<6){Toggle();lastDown=0;break;}
    lastDown=now;lastPoint=p;
    if((GetAsyncKeyState(1)&0x8000)!=0){
     ReleaseCapture();SendMessage(Handle,0xA1,new IntPtr(2),new IntPtr((p.Y<<16)|(p.X&65535)));
    }
    break;
  }
 }
 void Toggle(){
  if(WindowState==FormWindowState.Maximized){
   ShowWindow(Handle,9);
   if(!normalSize.IsEmpty){Bounds=normalSize;normalSize=Rectangle.Empty;}
  }else{normalSize=Bounds;ShowWindow(Handle,3);}
 }
 void Fit(){
  if(controller==null||closing)return;
  bool max=WindowState==FormWindowState.Maximized;
  if(WindowState==FormWindowState.Minimized){controller.Visible(0);return;}
  Rect r=new Rect();r.l=r.t=6;r.r=ClientSize.Width-6;r.b=ClientSize.Height-6;
  if(max){
   var wa=Screen.FromHandle(Handle).WorkingArea;var origin=PointToScreen(Point.Empty);
   r.l=Math.Max(0,wa.Left-origin.X);r.t=Math.Max(0,wa.Top-origin.Y);
   r.r=Math.Min(ClientSize.Width,wa.Right-origin.X);r.b=Math.Min(ClientSize.Height,wa.Bottom-origin.Y);
  }
  if(r.r>r.l&&r.b>r.t)controller.Bounds(r);
  controller.Visible(1);if(ready)web.Post(max?"maximized":"normal");
 }
 protected override void OnResize(EventArgs e){
  base.OnResize(e);Fit();
  if(!minimizedBounds.IsEmpty&&WindowState==FormWindowState.Normal&&IsHandleCreated){
   Rectangle prior=minimizedBounds;minimizedBounds=Rectangle.Empty;
   BeginInvoke(new Action(delegate{if(!closing&&WindowState==FormWindowState.Normal)Bounds=prior;}));
  }
 }
 protected override void OnMove(EventArgs e){base.OnMove(e);if(controller!=null&&!closing)controller.Moved();}
 protected override void OnFormClosing(FormClosingEventArgs e){
  if(ready&&!closing&&e.CloseReason==CloseReason.UserClosing){e.Cancel=true;web.Post("checkClose");return;}
  closing=true;if(controller!=null)controller.Close();base.OnFormClosing(e);
 }
}
