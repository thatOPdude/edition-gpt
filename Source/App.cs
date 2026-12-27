using System;
using System.IO;
using System.Diagnostics;
using System.Threading;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using System.Reflection;
[assembly:AssemblyTitle("Edition GPT")]
[assembly:AssemblyProduct("Edition GPT")]
class App {
 [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h,int msg,IntPtr w,IntPtr l);
 [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
 [STAThread] static void Main(string[] args){
  string dir=AppDomain.CurrentDomain.BaseDirectory;
  Directory.SetCurrentDirectory(dir);
  bool desktop=Array.IndexOf(args,"--desktop-test")>=0;
  bool test=desktop||Array.IndexOf(args,"--verify")>=0;
  Studio.SetProcessDpiAwarenessContext(new IntPtr(-4));
  string data=Path.Combine(dir,desktop?"Work\\NativeQA":test?"Work\\Verify":"Data");
  Directory.CreateDirectory(data);
  Directory.CreateDirectory("Temp");
  foreach(string key in new[]{"TMP","TEMP","TMPDIR"}) Environment.SetEnvironmentVariable(key,Path.GetFullPath("Temp"));
  using(var mutex=new Mutex(true,"Local\\EditionGPTPortable"+test,out created)){
   string pid=Path.Combine(data,"window.txt");
   if(!created){
    try{SetForegroundWindow(new IntPtr(long.Parse(File.ReadAllText(pid))));}catch{}
    return;
   }
   Process service=null;
   try{
    Tool("ffmpeg");Tool("ffprobe");
    var start=new ProcessStartInfo(Tool("python"),"-B -u Source\\editor.py"+(test?" --test":""));
    start.UseShellExecute=false; start.CreateNoWindow=true; start.RedirectStandardOutput=true; start.RedirectStandardError=true;
    service=Process.Start(start);
    service.ErrorDataReceived+=(s,e)=>{if(e.Data!=null && e.Data.IndexOf("HTTP/")<0) try{File.AppendAllText(Path.Combine(data,"service.log"),e.Data+"\r\n");}catch{}};
    service.BeginErrorReadLine();
    string url=service.StandardOutput.ReadLine();
    if(url==null || !url.StartsWith("http://127.0.0.1:")) throw new Exception("Could not start the editor service. See Data\\service.log.");
    if(desktop||(!test&&File.Exists(Path.Combine(dir,"WebView2Loader.dll")))){
     Application.EnableVisualStyles();
     Application.Run(new Studio(url,data,desktop));
     return;
    }
    string flags="--no-first-run --no-default-browser-check --disable-background-mode --disable-sync --disable-extensions --window-size=1320,850 --user-data-dir=\""+data+"\" --app="+url;
    if(test)File.WriteAllText(Path.Combine(data,"verify-url.txt"),url);
    if(test)flags+=" --headless=new --remote-debugging-port=0 --mute-audio --disable-gpu";
    var app=new ProcessStartInfo(Browser(),flags);
    app.UseShellExecute=false;app.CreateNoWindow=true;
    using(var window=Process.Start(app))
    using(var icon=new System.Drawing.Icon(@"Source\Edition.ico",32,32)){
     if(!test) for(int i=0;i<150&&!window.HasExited;i++){
      window.Refresh();IntPtr h=window.MainWindowHandle;
      if(h!=IntPtr.Zero){
       File.WriteAllText(pid,h.ToInt64().ToString());
       SendMessage(h,128,IntPtr.Zero,icon.Handle);SendMessage(h,128,new IntPtr(1),icon.Handle);break;
      }
      Thread.Sleep(100);
     }
     window.WaitForExit();
    }
   }catch(Exception e){
    if(test) File.WriteAllText(Path.Combine(data,"error.txt"),e.ToString());
    else MessageBox.Show(e.Message,"Edition GPT",MessageBoxButtons.OK,MessageBoxIcon.Error);
    Environment.ExitCode=1;
   }finally{if(service!=null&&!service.HasExited)service.Kill();if(File.Exists(pid))File.Delete(pid);if(test&&File.Exists(Path.Combine(data,"verify-url.txt")))File.Delete(Path.Combine(data,"verify-url.txt"));}
  }
 }
 static bool created;
 static string Tool(string name){
  foreach(string raw in (Environment.GetEnvironmentVariable("PATH")??"").Split(';')){
   string path=raw.Trim().Trim('"');
   if(!Path.IsPathRooted(path))continue;
   string file=Path.Combine(path,name+".exe");
   if(File.Exists(file)&&file.IndexOf(@"\Microsoft\WindowsApps\",StringComparison.OrdinalIgnoreCase)<0)return file;
  }
  throw new Exception("Missing "+name+".exe. See README.md for prerequisites and PATH setup.");
 }
 static string Browser(){
  foreach(string root in new[]{Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)})
   foreach(string file in new[]{@"Google\Chrome\Application\chrome.exe",@"Microsoft\Edge\Application\msedge.exe"}){
    string path=Path.Combine(root,file);
    if(File.Exists(path))return path;
   }
  throw new Exception("Chrome or Edge is required. See README.md.");
 }
}
