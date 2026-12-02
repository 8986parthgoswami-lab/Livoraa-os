"""Turn an untrusted upload into a clean image.

The picture is decoded and re-encoded, which proves it is an image and drops hidden metadata
such as the GPS location phones add.
"""

import io
import warnings

from PIL import Image, ImageOps

MAX_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 50_000_000
FORMATS = ("JPEG", "PNG", "WEBP")


class BadImageError(ValueError):
    pass


def clean_image(data: bytes, *, keep_transparency: bool) -> bytes:
    """Return JPEG (photos, up to 1600px) or PNG (logos, up to 512px)."""
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data), formats=FORMATS) as source:
                if source.width * source.height > MAX_PIXELS:
                    raise BadImageError("That picture is too large.")
                image = ImageOps.exif_transpose(source)
                side = 512 if keep_transparency else 1600
                image = image.convert("RGBA")
                image.thumbnail((side, side))
    except BadImageError:
        raise
    except Exception as exc:  # decoders raise many types on hostile input
        raise BadImageError("Use a JPEG, PNG or WebP picture.") from exc
    out = io.BytesIO()
    # A new canvas carries no metadata from the original file.
    if keep_transparency:
        canvas = Image.new("RGBA", image.size)
        canvas.paste(image)
        canvas.save(out, "PNG", optimize=True)
    else:
        canvas = Image.new("RGB", image.size, "white")
        canvas.paste(image, mask=image.getchannel("A"))
        canvas.save(out, "JPEG", quality=82, optimize=True)
    return out.getvalue()
