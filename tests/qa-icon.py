"""Verify the packaged PE contains every image from the supplied ICO."""
import ctypes as c
from ctypes import wintypes as w
from pathlib import Path
import struct, sys
exe, icon = map(Path, sys.argv[1:3])
k=c.WinDLL('kernel32',use_last_error=True)
k.LoadLibraryExW.argtypes=[w.LPCWSTR,w.HANDLE,w.DWORD];k.LoadLibraryExW.restype=w.HMODULE
k.FindResourceW.argtypes=[w.HMODULE,c.c_void_p,c.c_void_p];k.FindResourceW.restype=w.HANDLE
k.SizeofResource.argtypes=[w.HMODULE,w.HANDLE];k.SizeofResource.restype=w.DWORD
k.LoadResource.argtypes=[w.HMODULE,w.HANDLE];k.LoadResource.restype=w.HANDLE
k.LockResource.argtypes=[w.HANDLE];k.LockResource.restype=c.c_void_p
k.FreeLibrary.argtypes=[w.HMODULE]
u=c.WinDLL('user32',use_last_error=True)
u.LoadImageW.argtypes=[w.HINSTANCE,c.c_void_p,w.UINT,c.c_int,c.c_int,w.UINT];u.LoadImageW.restype=w.HANDLE
u.DestroyIcon.argtypes=[w.HANDLE]
s=c.WinDLL('shell32',use_last_error=True)
s.ExtractIconExW.argtypes=[w.LPCWSTR,c.c_int,c.POINTER(w.HANDLE),c.POINTER(w.HANDLE),w.UINT];s.ExtractIconExW.restype=w.UINT
module=k.LoadLibraryExW(str(exe.resolve()),None,0x22)
assert module, c.get_last_error()
def resource(kind,index):
    ref=k.FindResourceW(module,index,kind)
    assert ref,(kind,index,c.get_last_error())
    size=k.SizeofResource(module,ref)
    return c.string_at(k.LockResource(k.LoadResource(module,ref)),size)
try:
    original=icon.read_bytes();reserved,kind,count=struct.unpack_from('<HHH',original)
    group=resource(14,1)
    assert struct.unpack_from('<HHH',group)==(reserved,kind,count)
    for i in range(count):
        entry=original[6+i*16:6+i*16+16]
        assert group[6+i*14:6+i*14+12]==entry[:12]
        length,offset=struct.unpack_from('<II',entry,8)
        rid=struct.unpack_from('<H',group,6+i*14+12)[0]
        assert resource(3,rid)==original[offset:offset+length]
    handle=u.LoadImageW(module,1,1,32,32,0)
    assert handle,('Window resource load failed',c.get_last_error())
    u.DestroyIcon(handle)
finally:
    k.FreeLibrary(module)
large,small=w.HANDLE(),w.HANDLE()
extracted=s.ExtractIconExW(str(exe.resolve()),0,c.byref(large),c.byref(small),1)
assert extracted>0,(extracted,c.get_last_error())
assert large and small
u.DestroyIcon(large);u.DestroyIcon(small)
print(f'PASS: {count} embedded ICO images match original; window icon resource and Explorer large/small extraction')
