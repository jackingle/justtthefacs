"""Register the specific shared FFmpeg DLL directory before importing Py-Feat."""
from pathlib import Path
import os,sys
_HANDLES=[]
def configure_ffmpeg():
    if sys.platform != "win32":
        return
    value=os.environ.get("JTF_FFMPEG_BIN")
    default=Path(os.environ.get("LOCALAPPDATA",str(Path.home()))) / "JustTheFACS" / "ffmpeg" / "ffmpeg-8.1-full_build-shared" / "bin"
    folder=Path(value) if value else default
    if folder.is_dir() and list(folder.glob("avcodec-*.dll")) and list(folder.glob("avutil-*.dll")):
        _HANDLES.append(os.add_dll_directory(str(folder.resolve())))
        os.environ["PATH"]=str(folder.resolve())+os.pathsep+os.environ.get("PATH","")
    elif value:
        raise RuntimeError("JTF_FFMPEG_BIN does not contain the FFmpeg shared DLLs.")
