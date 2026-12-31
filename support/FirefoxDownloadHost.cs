using System;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using System.Xml.Linq;
using System.Collections.Generic;
using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

static class FirefoxDownloadHost {
    static readonly HashSet<string> ReservedNames=new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
        "CON","PRN","AUX","NUL","COM1","COM2","COM3","COM4","COM5","COM6","COM7","COM8","COM9",
        "LPT1","LPT2","LPT3","LPT4","LPT5","LPT6","LPT7","LPT8","LPT9"
    };

    static string SafeFolder(string value) {
        foreach(char c in Path.GetInvalidFileNameChars()) value=value.Replace(c, '_');
        value=value.Trim().TrimEnd('.');
        if(value.Length>100) value=value.Substring(0,100).TrimEnd();
        if(String.IsNullOrWhiteSpace(value)) return "ChatGPT conversation";
        if(ReservedNames.Contains(value)) value="_"+value;
        return value;
    }

    static IEnumerable<string> DestinationPaths(string directory,string filename) {
        yield return Path.Combine(directory,filename);
        string stem=Path.GetFileNameWithoutExtension(filename), extension=Path.GetExtension(filename);
        for(int n=2;n<10000;n++) {
            yield return Path.Combine(directory,stem+" ("+n+")"+extension);
        }
    }

    static string OriginalName(IDictionary<string,object> message, string source) {
        string fallback=Path.GetFileName(source);
        if(message.ContainsKey("isPrivate") && Convert.ToBoolean(message["isPrivate"])) return fallback;
        if(!message.ContainsKey("startTime") || !message.ContainsKey("sourceUrl")) return fallback;
        string metadata=Path.Combine(QueueDirectory(),"original-names.json");
        string sourceUrl=SourceUrl(message);
        if(sourceUrl==null) return fallback;
        for(int attempt=0;attempt<6;attempt++) {
            try {
                if(File.Exists(metadata) && new FileInfo(metadata).Length<2097152) {
                    var records=new JavaScriptSerializer().Deserialize<List<Dictionary<string,object>>>(File.ReadAllText(metadata));
                    foreach(var record in records) {
                        if(!String.Equals(Convert.ToString(record["source"]),source,StringComparison.OrdinalIgnoreCase) ||
                           Convert.ToDouble(record["startTime"])!=Convert.ToDouble(message["startTime"]) ||
                           Convert.ToString(record["sourceUrl"])!=sourceUrl) continue;
                        string name=Convert.ToString(record["name"]);
                        if(!String.IsNullOrWhiteSpace(name) && name==Path.GetFileName(name) &&
                           name.IndexOfAny(Path.GetInvalidFileNameChars())<0 && !name.EndsWith(".") && !name.EndsWith(" ") &&
                           !ReservedNames.Contains(Path.GetFileNameWithoutExtension(name))) return name;
                    }
                }
            } catch { /* Missing or stale metadata must never prevent routing. */ }
            if(attempt<5) Thread.Sleep(100);
        }
        return fallback;
    }

    static string QueueDirectory() {
        // Use the same environment as Firefox, including when its profile is isolated.
        string local=Environment.GetEnvironmentVariable("LOCALAPPDATA");
        if(String.IsNullOrWhiteSpace(local) || !Path.IsPathRooted(local))
            local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        return Path.Combine(local,"Programs","ChatGPTFolderLauncher","sync-requests");
    }

    static string SourceUrl(IDictionary<string,object> message) {
        object field;
        if(!message.TryGetValue("sourceUrl",out field) || !(field is string)) return null;
        string url=(string)field;
        // The extension sends an empty URL for generated files. Defend against
        // legacy clients supplying actual blob identifiers or inline payloads.
        if(url=="" || url.StartsWith("blob:",StringComparison.OrdinalIgnoreCase) ||
           url.StartsWith("data:",StringComparison.OrdinalIgnoreCase)) return "";
        // Validate the authority only. .NET Framework Uri limits total length
        // to ~64K characters even for valid, browser-supplied query strings.
        int offset=url.StartsWith("https://",StringComparison.OrdinalIgnoreCase) ? 8 :
                   url.StartsWith("http://",StringComparison.OrdinalIgnoreCase) ? 7 : 0;
        if(offset==0) return null;
        int end=url.IndexOfAny(new [] {'/','?','#'},offset);
        Uri uri;
        if(!Uri.TryCreate(end<0 ? url : url.Substring(0,end),UriKind.Absolute,out uri) ||
           uri.Host.Length==0 || uri.UserInfo.Length!=0) return null;
        return url;
    }

    static long UnixMilliseconds(DateTime utc) {
        return (utc.Ticks-new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).Ticks)/TimeSpan.TicksPerMillisecond;
    }

    static string Synchronize(IDictionary<string,object> message,string destination) {
        // The move is already committed. Any failure here only affects the
        // download list, and must never cause a retry of the file operation.
        bool queued=false;
        try {
            string source=(string)message["source"];
            if(String.Equals(source,destination,StringComparison.OrdinalIgnoreCase)) return "unchanged";
            if(message.ContainsKey("isPrivate") && Convert.ToBoolean(message["isPrivate"])) return "unavailable";
            string sourceUrl=SourceUrl(message);
            if(sourceUrl==null || !message.ContainsKey("startTime") || message["startTime"]==null) return "unavailable";
            var file=new FileInfo(destination);
            var serializer=new JavaScriptSerializer();
            string json=serializer.Serialize(new {
                syncVersion=2, source, destination, sourceUrl,
                startTime=Convert.ToInt64(message["startTime"]),
                fileSize=file.Length, modifiedMs=UnixMilliseconds(file.LastWriteTimeUtc),
                queuedAt=UnixMilliseconds(DateTime.UtcNow)
            });
            if(Encoding.UTF8.GetByteCount(json)>256*1024) return "unavailable";
            string queue=QueueDirectory();
            Directory.CreateDirectory(queue);
            string id=Path.Combine(queue,Guid.NewGuid().ToString("N"));
            string temp=id+".json.tmp";
            try {
                File.WriteAllText(temp,json,new UTF8Encoding(false));
                File.Move(temp,id+".json");
                queued=true;
            } finally {
                if(!queued) File.Delete(temp);
            }

            // Only a per-request acknowledgment can confirm a relocation.
            // The shared last-result.json can belong to a different download.
            string ack=id+".ack.json";
            var timer=Stopwatch.StartNew();
            while(timer.ElapsedMilliseconds<4000) {
                if(File.Exists(ack)) {
                    if(new FileInfo(ack).Length>4096) return "unconfirmed";
                    var result=serializer.Deserialize<Dictionary<string,object>>(File.ReadAllText(ack));
                    object applied;
                    bool synced=result!=null && result.TryGetValue("applied",out applied) && true.Equals(applied);
                    try { File.Delete(ack); } catch(IOException) {} catch(UnauthorizedAccessException) {}
                    return synced ? "synced" : "unconfirmed";
                }
                Thread.Sleep(75);
            }
        } catch { return queued ? "unconfirmed" : "unavailable"; }
        return "unconfirmed";
    }

    [DllImport("shell32.dll", CharSet=CharSet.Unicode)]
    static extern int SHGetKnownFolderPath(ref Guid id, uint flags, IntPtr token, out IntPtr path);

    static string DownloadsFolder() {
        Guid id=new Guid("374DE290-123F-4565-9164-39C4925E467B");
        IntPtr path;
        int result=SHGetKnownFolderPath(ref id,0,IntPtr.Zero,out path);
        if(result!=0) Marshal.ThrowExceptionForHR(result);
        try {
            string folder=Marshal.PtrToStringUni(path);
            if(String.IsNullOrWhiteSpace(folder) || !Directory.Exists(folder)) throw new IOException("Windows Downloads folder is unavailable.");
            return folder;
        } finally { Marshal.FreeCoTaskMem(path); }
    }

    static string ConfiguredTemp() {
        string settings=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"folders.xml");
        if(!File.Exists(settings)) return DownloadsFolder();
        string temp=(string)XDocument.Load(settings).Root.Element("Temp");
        if(String.IsNullOrWhiteSpace(temp) || !Path.IsPathRooted(temp)) throw new IOException("The configured TEMP folder is invalid.");
        return Path.GetFullPath(temp);
    }

    static string Move(IDictionary<string,object> message) {
        string source=Convert.ToString(message["source"]);
        if(!Path.IsPathRooted(source) || !File.Exists(source)) throw new IOException("Downloaded file does not exist.");
        string mode=message.ContainsKey("mode") ? Convert.ToString(message["mode"]) : "";
        string directory;
        if(String.Equals(mode,"chatgpt",StringComparison.OrdinalIgnoreCase)) {
            string temp=ConfiguredTemp();
            string conversation=SafeFolder(message.ContainsKey("conversation") ? Convert.ToString(message["conversation"]) : "");
            directory=Path.GetFullPath(Path.Combine(temp,conversation));
            string root=temp.TrimEnd(Path.DirectorySeparatorChar)+Path.DirectorySeparatorChar;
            if(!directory.StartsWith(root,StringComparison.OrdinalIgnoreCase)) throw new IOException("Unsafe destination path.");
        } else if(String.Equals(mode,"folder",StringComparison.OrdinalIgnoreCase)) {
            string folder=message.ContainsKey("folder") ? Convert.ToString(message["folder"]) : "";
            if(String.IsNullOrWhiteSpace(folder) || !Path.IsPathRooted(folder)) throw new IOException("The destination folder is invalid.");
            directory=Path.GetFullPath(folder);
        } else throw new IOException("Unknown download route.");
        Directory.CreateDirectory(directory);
        string sourceDirectory=Path.GetFullPath(Path.GetDirectoryName(source)).TrimEnd(Path.DirectorySeparatorChar);
        if(String.Equals(sourceDirectory,directory.TrimEnd(Path.DirectorySeparatorChar),StringComparison.OrdinalIgnoreCase)) return source;
        bool sameDrive=String.Equals(Path.GetPathRoot(source),Path.GetPathRoot(directory),StringComparison.OrdinalIgnoreCase);
        foreach(string destination in DestinationPaths(directory,OriginalName(message,source))) {
            if(File.Exists(destination) || Directory.Exists(destination)) continue;
            try {
                if(sameDrive) File.Move(source,destination);
                else File.Copy(source,destination,false);
            } catch(IOException ex) {
                // Another host can claim the candidate after File.Exists.
                int code=ex.HResult & 0xffff;
                if(code==80 || code==183) continue; // ERROR_FILE_EXISTS / ERROR_ALREADY_EXISTS
                throw;
            }
            if(!sameDrive) {
                try { File.Delete(source); }
                catch { File.Delete(destination); throw; }
            }
            return destination;
        }
        throw new IOException("Unable to select a unique destination filename.");
    }

    static string ChooseFolder(IDictionary<string,object> message) {
        using(var dialog=new FolderBrowserDialog()) {
            dialog.Description="Choose a download destination folder";
            dialog.ShowNewFolderButton=true;
            string initial=message.ContainsKey("initialFolder") ? Convert.ToString(message["initialFolder"]) : "";
            if(!String.IsNullOrWhiteSpace(initial) && Directory.Exists(initial)) dialog.SelectedPath=initial;
            return dialog.ShowDialog()==DialogResult.OK ? dialog.SelectedPath : "";
        }
    }

    static string Reveal(IDictionary<string,object> message) {
        string target=message.ContainsKey("path") ? Convert.ToString(message["path"]) : "";
        if(String.IsNullOrWhiteSpace(target) || !Path.IsPathRooted(target)) throw new IOException("The destination path is invalid.");
        target=Path.GetFullPath(target);
        string directory=Directory.Exists(target) ? target : Path.GetDirectoryName(target);
        if(String.IsNullOrWhiteSpace(directory) || !Directory.Exists(directory)) throw new IOException("The destination folder no longer exists.");
        Type shellType=Type.GetTypeFromProgID("Shell.Application");
        if(shellType==null) throw new IOException("The Windows shell is unavailable.");
        object shell=Activator.CreateInstance(shellType);
        try {
            shellType.InvokeMember("Open",BindingFlags.InvokeMethod,null,shell,new object[] { directory });
            if(File.Exists(target)) {
                string filename=Path.GetFileName(target);
                for(int attempt=0;attempt<40;attempt++) {
                    Thread.Sleep(100);
                    object windows=shellType.InvokeMember("Windows",BindingFlags.InvokeMethod,null,shell,null);
                    int count=Convert.ToInt32(windows.GetType().InvokeMember("Count",BindingFlags.GetProperty,null,windows,null));
                    for(int index=0;index<count;index++) {
                        try {
                            object window=windows.GetType().InvokeMember("Item",BindingFlags.InvokeMethod,null,windows,new object[] { index });
                            if(window==null) continue;
                            object document=window.GetType().InvokeMember("Document",BindingFlags.GetProperty,null,window,null);
                            if(document==null) continue;
                            object folder=document.GetType().InvokeMember("Folder",BindingFlags.GetProperty,null,document,null);
                            if(folder==null) continue;
                            object self=folder.GetType().InvokeMember("Self",BindingFlags.GetProperty,null,folder,null);
                            string openPath=Convert.ToString(self.GetType().InvokeMember("Path",BindingFlags.GetProperty,null,self,null));
                            if(!String.Equals(Path.GetFullPath(openPath).TrimEnd(Path.DirectorySeparatorChar),directory.TrimEnd(Path.DirectorySeparatorChar),StringComparison.OrdinalIgnoreCase)) continue;
                            object item=folder.GetType().InvokeMember("ParseName",BindingFlags.InvokeMethod,null,folder,new object[] { filename });
                            if(item==null) continue;
                            document.GetType().InvokeMember("SelectItem",BindingFlags.InvokeMethod,null,document,new object[] { item, 29 });
                            return target;
                        } catch(COMException) {
                            // Explorer can expose a window before its folder view is ready.
                        }
                    }
                }
                throw new IOException("The folder opened, but Windows Explorer could not select the downloaded file.");
            }
        } finally {
            if(shell!=null && Marshal.IsComObject(shell)) Marshal.FinalReleaseComObject(shell);
        }
        return target;
    }

    [STAThread]
    static void Main() {
        var input=Console.OpenStandardInput();
        var output=Console.OpenStandardOutput();
        byte[] sizeBytes=new byte[4];
        if(input.Read(sizeBytes,0,4)!=4) return;
        int size=BitConverter.ToInt32(sizeBytes,0);
        if(size<2 || size>1024*1024) return;
        byte[] data=new byte[size];
        int offset=0, read;
        while(offset<size && (read=input.Read(data,offset,size-offset))>0) offset+=read;
        var json=new JavaScriptSerializer();
        object response;
        try {
            var message=json.Deserialize<Dictionary<string,object>>(Encoding.UTF8.GetString(data,0,offset));
            string action=message.ContainsKey("action") ? Convert.ToString(message["action"]) : "move";
            if(String.Equals(action,"defaultFolders",StringComparison.OrdinalIgnoreCase))
                response=new {ok=true,downloads=DownloadsFolder(),chatgpt=ConfiguredTemp()};
            else if(String.Equals(action,"chooseFolder",StringComparison.OrdinalIgnoreCase))
                response=new { ok=true, folder=ChooseFolder(message) };
            else if(String.Equals(action,"reveal",StringComparison.OrdinalIgnoreCase))
                response=new { ok=true, path=Reveal(message) };
            else if(String.Equals(action,"originalName",StringComparison.OrdinalIgnoreCase))
                response=new { ok=true, name=OriginalName(message,Convert.ToString(message["source"])) };
            else if(String.Equals(action,"move",StringComparison.OrdinalIgnoreCase)) {
                string destination=Move(message);
                response=new { ok=true, destination, syncStatus=Synchronize(message,destination) };
            }
            else throw new IOException("Unknown native host action.");
        } catch(Exception ex) { response=new { ok=false, error=ex.Message }; }
        byte[] reply=Encoding.UTF8.GetBytes(json.Serialize(response));
        byte[] replySize=BitConverter.GetBytes(reply.Length);
        output.Write(replySize,0,replySize.Length); output.Write(reply,0,reply.Length); output.Flush();
    }
}
