param(
    [Parameter(Mandatory=$true)][string]$Executable,
    [Parameter(Mandatory=$true)][string]$Icon
)
$ErrorActionPreference = 'Stop'
# Resource 1 is also loaded by Tao for the title bar and taskbar.
if (-not ('KeychainIconResources' -as [type])) {
    Add-Type -TypeDefinition @"
using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
public static class KeychainIconResources {
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr BeginUpdateResource(string file, bool deleteExisting);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool UpdateResource(IntPtr handle, IntPtr type, IntPtr name, ushort language, byte[] data, uint size);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool EndUpdateResource(IntPtr handle, bool discard);
    static void Check(bool ok) { if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error()); }
    public static void Embed(string executable, string icon) {
        byte[] bytes=File.ReadAllBytes(icon);
        using (var reader=new BinaryReader(new MemoryStream(bytes))) {
            if(reader.ReadUInt16()!=0 || reader.ReadUInt16()!=1) throw new InvalidDataException("Not an ICO file");
            ushort count=reader.ReadUInt16();
            if(count==0 || 6L+count*16L>bytes.Length) throw new InvalidDataException("Invalid ICO directory");
            var images=new byte[count][];
            var group=new MemoryStream();
            using(var writer=new BinaryWriter(group, System.Text.Encoding.UTF8, true)) {
                writer.Write((ushort)0);writer.Write((ushort)1);writer.Write(count);
                for(ushort i=0;i<count;i++) {
                    byte[] fields=reader.ReadBytes(12);uint offset=reader.ReadUInt32();
                    uint length=BitConverter.ToUInt32(fields,8);
                    if((ulong)offset+length>(ulong)bytes.Length || length>int.MaxValue) throw new InvalidDataException("Invalid ICO image");
                    images[i]=new byte[(int)length];Array.Copy(bytes,offset,images[i],0,length);
                    writer.Write(fields);writer.Write((ushort)(i+1));
                }
            }
            IntPtr handle=BeginUpdateResource(executable,false);
            if(handle==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error());
            try {
                for(int i=0;i<count;i++) Check(UpdateResource(handle,(IntPtr)3,(IntPtr)(i+1),0,images[i],(uint)images[i].Length));
                byte[] directory=group.ToArray();
                Check(UpdateResource(handle,(IntPtr)14,(IntPtr)1,0,directory,(uint)directory.Length));
            } catch { EndUpdateResource(handle,true);throw; }
            Check(EndUpdateResource(handle,false));
        }
    }
}
"@
}
[KeychainIconResources]::Embed((Resolve-Path -LiteralPath $Executable).Path,(Resolve-Path -LiteralPath $Icon).Path)
