import pathlib
import subprocess
import tempfile
import unittest
import shutil
from deep_scan import normalize_roi, scan_video, probe_video, Cancelled
from pyfeat_backend import LargestFaceDetector

class SelectionTest(unittest.TestCase):
    def test_largest_before_model(self):
        a=LargestFaceDetector(lambda _: [[[0,0,9,9,.9],[0,0,20,20,.8],[0,0,50,50,.1]],[]])
        result=a(None)
        self.assertEqual(a.counts,[2,0])
        self.assertEqual(result,[[[0,0,20,20,.8]],[]])
    def test_invalid_roi(self):
        with self.assertRaises(ValueError):normalize_roi([.5,.5,.7,.7])

@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"),"FFmpeg not installed")
class DecodeTest(unittest.TestCase):
    def test_exact_decode_and_cancel(self):
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)/"sample.mp4"
            subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","testsrc2=size=160x120:rate=24","-t","1","-c:v","mpeg4",str(p)],check=True)
            class Backend:
                def predict_batch(self,images):
                    self.shape=images.shape
                    return [{"face":True,"aus":{"24":.5},"facesDetected":1,"facesAnalyzed":1} for _ in images]
            b=Backend();rows=[];meta=scan_video(p,b,roi=(.25,0,.5,1),start=.25,end=.5,batch=3,on_batch=rows.extend)
            self.assertEqual(meta["total"],7)
            self.assertEqual([r["sourceFrame"] for r in rows],list(range(6,13)))
            self.assertEqual(b.shape[1:3],(120,80))
            self.assertAlmostEqual(rows[0]["time"],.25,places=5)
            quick=[];qm=scan_video(p,b,start=.25,end=.5,batch=3,stride=4,on_batch=quick.extend)
            self.assertEqual(qm["total"],2)
            self.assertEqual(qm["expectedSourceFrames"],7)
            self.assertEqual(qm["sampleStride"],4)
            self.assertEqual([r["sourceFrame"] for r in quick],[6,10])
            self.assertAlmostEqual(quick[1]["time"],10/24,places=5)
            with self.assertRaises(Cancelled):scan_video(p,b,start=0,end=.5,cancelled=lambda:True)
if __name__=="__main__":unittest.main()
