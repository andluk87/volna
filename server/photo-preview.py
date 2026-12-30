"""Generate one bounded chat preview. The API serves the original on failure."""
import io
import resource
import sys
import warnings

from PIL import Image, ImageOps

# Isolate image decoding from the API process. No network or user-supplied paths.
resource.setrlimit(resource.RLIMIT_AS, (384 << 20, 384 << 20))
resource.setrlimit(resource.RLIMIT_CPU, (3, 3))
Image.MAX_IMAGE_PIXELS = 40_000_000
warnings.simplefilter('error', Image.DecompressionBombWarning)


def preview(filename):
    with Image.open(filename, formats=["JPEG", "PNG", "WEBP"]) as image:
        if getattr(image, "is_animated", False) or max(image.size) > 32768:
            return
        # thumbnail() also uses JPEG decoder subsampling before the final resize.
        image.thumbnail((960, 960), Image.Resampling.LANCZOS, reducing_gap=2.0)
        upright = ImageOps.exif_transpose(image)
        alpha = "A" in upright.getbands() or "transparency" in upright.info
        frame = upright.convert("RGBA" if alpha else "RGB")
        frame.info.clear()
        data = io.BytesIO()
        if alpha:
            frame.save(data, format="WEBP", quality=81, method=2)
        else:
            frame.save(data, format="JPEG", quality=82)
        if data.tell() <= 512 * 1024:
            sys.stdout.buffer.write(data.getvalue())


if __name__ == "__main__":
    preview(sys.argv[1])
